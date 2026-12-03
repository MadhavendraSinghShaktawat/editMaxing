import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import type { McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { ChatRow, Chats, Station } from "./claude/chat.ts";
import { inside } from "./claude/policy.ts";
import { DIRS, PLUGIN_DIR, resolveMcp } from "./config.ts";
import { mindDir, mindInstalled, mindPython } from "./mind.ts";
import type { Database } from "./db.ts";
import type { Files } from "./files.ts";
import type { Library } from "./library.ts";
import { BROLL_LAYOUTS, BROLL_ROLES } from "./library.ts";
import { frameAt } from "./lib/media.ts";
import { secrets } from "./lib/secrets.ts";
import { SCRAPE_MCP, scrapeKeyFor } from "./social.ts";
import { probe } from "./lib/media.ts";
import type { Memory } from "./memory.ts";
import type { Styles } from "./styles.ts";
import type { Mind } from "./mind.ts";

export const EPIDEMIC_URL = "https://www.epidemicsound.com/a/mcp-service/mcp";
/** Envato's own MCP server for Envato Elements. Search only, with no sign-in: results link to Envato, where the person downloads and licenses. */
export const ENVATO_URL = "https://mcp.envato.com/mcp";

type Deps = { db: Database; chats: () => Chats; files: Files; library: Library; styles: Styles; memory: Memory; epidemicKey: (chat: ChatRow) => string; envato: (chat: ChatRow) => boolean; scrape: (chat: ChatRow) => boolean; resolve?: (chat: ChatRow) => boolean; mind?: Mind };
type Result = { content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[]; isError?: boolean };

const STAGES: Record<string, { station: Station; detail: string }> = {
  planning: { station: "living", detail: "Studying the style and the footage" },
  cutting: { station: "cutting", detail: "Making the rough cut" },
  broll: { station: "library", detail: "Choosing B-roll" },
  captions: { station: "captions", detail: "Placing text" },
  graphics: { station: "animation", detail: "Building graphics" },
  sound: { station: "sound", detail: "Designing sound" },
  review: { station: "review", detail: "Ready for review" },
};

const text = (v: unknown): Result => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v) }] });

/** A failed tool should tell Claude what went wrong, not end the turn. */
const safe = <A>(fn: (args: A, extra: { signal?: AbortSignal }) => Promise<Result>) => async (args: A, extra: unknown): Promise<Result> => {
  try {
    return await fn(args, extra as { signal?: AbortSignal });
  } catch (e) {
    return { content: [{ type: "text", text: (e as Error).message }], isError: true };
  }
};

/** A tool can only reach this mission, the file store and the library. */
function allowedPath(chat: ChatRow, path: string) {
  const full = resolve(chat.cwd, path);
  if (![chat.cwd, DIRS.files, DIRS.library, PLUGIN_DIR].some((root) => inside(full, root))) throw new Error(`That path is outside this mission: ${path}`);
  if (!existsSync(full)) throw new Error(`There is no file at ${path}.`);
  return full;
}

export function dojoServer(chat: ChatRow, d: Deps) {
  const id = chat.id;
  // Every library call runs as the person who owns this chat, so an editor only finds their footage.
  const owner = chat.owner_id ?? "";
  const shotFor = (shotId: string) => {
    d.library.mustSeeShot(owner, shotId);
    return d.library.shot(shotId);
  };
  const chats = d.chats;
  const review = (body: string, at: number | null, kind: string, data?: unknown) => {
    d.db.run("INSERT INTO review_items (chat_id, at_seconds, text, kind, data, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, at, body, kind, data === undefined ? null : JSON.stringify(data), Date.now());
  };
  const sendVideo = (path: string, name: string, label: string, data: unknown = {}) => chats().note(id, "editor", "video", label, { name, path, ...(data as object) });

  return createSdkMcpServer({
    name: "dojo",
    version: "1.0.0",
    tools: [
      tool("set_stage", "Mark which stage of the edit you are on. Call it before each stage.", { stage: z.enum(["planning", "cutting", "broll", "captions", "graphics", "sound", "review"]) }, safe(async ({ stage }) => {
        // Only the end of a turn makes an editor idle. They may still be working after reaching a stage.
        chats().status(id, { stage, status: "working", ...STAGES[stage] });
        return text("ok");
      })),
      tool("log_call", "Record a decision you made without asking, so it appears in the user's Review list. Say what you chose and why in one short line.", { text: z.string(), atSeconds: z.number().optional() }, safe(async (a) => {
        review(a.text, a.atSeconds ?? null, "call");
        return text("Logged.");
      })),
      tool("ask_choice", "Pause and ask the user to pick. Only when the edit can't go on without the answer. For B-roll, pass shotIds from search results so they see real filmstrips.", {
        question: z.string(), line: z.string().optional(),
        options: z.array(z.strictObject({ label: z.string(), detail: z.string().optional(), shotId: z.string().optional() })).min(2).max(6),
      }, safe(async (a, extra) => {
        const shots = a.options.some((o) => o.shotId);
        const options = a.options.map((o) => {
          if (!o.shotId) return o;
          const s = shotFor(o.shotId);
          return { ...o, seconds: s.t1 - s.t0, summary: s.card?.summary ?? "" };
        });
        const answer = (await chats().ask(id, shots ? "broll" : "choice", { question: a.question, line: a.line, options }, extra.signal)) as { label?: string; shotId?: string; note?: string } | null;
        if (!answer) return text("The user didn't answer. Make the call yourself and log it.");
        if (a.line) for (const o of a.options) if (o.shotId) d.library.logChoice(owner, a.line, o.shotId, o.shotId === answer.shotId, id);
        // The person's own pick is the strongest taste signal there is. Memory compares it with what they passed over.
        if (owner) {
          const describe = (o: (typeof options)[number]) => ("summary" in o && o.summary ? `"${o.summary}"` : `"${o.label}"`);
          const chosen = options.find((o) => (answer.shotId ? o.shotId === answer.shotId : o.label === answer.label));
          const passed = options.filter((o) => o !== chosen);
          const said = chosen ? `Picked ${describe(chosen)}` : `Answered ${JSON.stringify(answer.note ?? answer.label ?? "")}`;
          d.memory.signal({ memberId: owner, chatId: id, clientId: chat.client_id, kind: shots ? "broll_pick" : "message", text: `${a.line ? `For the line ${JSON.stringify(a.line)}: ` : `${a.question} `}${said}. Passed over: ${passed.map(describe).join("; ") || "nothing"}.${answer.note ? ` They added: ${answer.note}` : ""}` });
        }
        return text(answer);
      })),

      tool("brain_status", "Where the editing brain stands for this chat: whether it is installed, whose memory it uses, how many answers and feedback notes are saved, and the style (its name for --style, its folder, whether it has been studied, and the videos to study if not). Call it first on every edit.", {}, safe(async () => {
        if (!d.mind) throw new Error("The editing brain isn't connected.");
        return text(d.mind.status(chats().row(id)));
      })),
      tool("save_style", "Save the style you just studied from this chat's reference, so the user can pick it for the next video without teaching it again. Call it once the style folder holds style.md.", { name: z.string().min(2).max(80).describe("A short name the user will recognise, like the creator or the look."), summary: z.string().min(10).max(600).describe("Two plain sentences on what this style looks and feels like."), colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(5).optional().describe("Canvas, text and accent colours measured from the reference, as hex.") }, safe(async (a) => {
        if (!d.mind) throw new Error("The editing brain isn't connected.");
        const saved = d.mind.saveStyle(chats().row(id), a.name, a.summary, a.colors ?? []);
        if (saved.created) chats().setBrief(id, { styleId: saved.styleId });
        const now = d.mind.status(chats().row(id));
        return text({ ...saved, style: now.style, next: saved.created ? "It is on the Styles board. Tell the user in one line that it will be picked for them next time." : "This chat's style was already saved." });
      })),
      tool("show_cut", "Show the user a video you rendered with the editing brain. It is pinned at the top of the chat as the latest cut. Use it for every cut you want them to watch, and for the final file.", { path: z.string().describe("A finished video inside this mission, usually under out/."), label: z.string().min(2).max(80).describe("What this is, like \"Rough cut\" or \"Final, 4K\"."), final: z.boolean().optional() }, safe(async (a) => {
        const full = resolve(chat.cwd, a.path);
        if (!inside(full, chat.cwd)) throw new Error(`Put the file inside this mission first: ${a.path}`);
        if (!existsSync(full)) throw new Error(`There is no file at ${a.path}.`);
        const m = await probe(full);
        if (!m.width || !(m.duration > 0)) throw new Error("That file has no video in it.");
        // The chat plays files from out/. One rendered elsewhere in the mission is linked there, not copied.
        const out = join(chat.cwd, "out");
        let shown = full;
        if (dirname(full) !== out) {
          mkdirSync(out, { recursive: true });
          shown = join(out, basename(full));
          rmSync(shown, { force: true });
          try {
            linkSync(full, shown);
          } catch {
            copyFileSync(full, shown);
          }
        }
        sendVideo(shown, a.label, a.final ? `Final: ${a.label}` : a.label, { final: !!a.final, seconds: Number(m.duration.toFixed(2)), width: m.width, height: m.height });
        return text({ shown: true, seconds: Number(m.duration.toFixed(2)), size: `${m.width}x${m.height}` });
      })),
      tool("view_frames", "See frames from any video, such as a render you just made. Use it to check captions, framing and overlays before saying a render looks right. Times are seconds into that video.", { path: z.string(), times: z.array(z.number()).min(1).max(8) }, safe(async (a) => {
        const full = allowedPath(chat, a.path);
        const dir = join(chat.cwd, "work/frames");
        mkdirSync(dir, { recursive: true });
        const images: Result["content"] = [];
        for (const [i, t] of a.times.entries()) {
          const path = join(dir, `${randomUUID()}-${i}.jpg`);
          await frameAt(full, t, path, 960);
          images.push({ type: "image", data: readFileSync(path).toString("base64"), mimeType: "image/jpeg" }, { type: "text", text: `Frame at ${t}s` });
          rmSync(path, { force: true });
        }
        return { content: images };
      })),

      tool("search_broll", "Search the B-roll library. Write angles that think like an editor: literal, cause, effect, metaphor and contrast, not just the words in the line.", {
        line: z.string().describe("The spoken line this shot sits under."), angles: z.array(z.string()).min(1).max(6), collection: z.string().optional(),
        orientation: z.enum(["vertical", "horizontal"]).optional(), minSeconds: z.number().optional(), energy: z.enum(["calm", "lively"]).optional(),
        role: z.enum(BROLL_ROLES).optional().describe("The job the shot must do: literal, proof, metaphor, contrast, list or texture."),
        layout: z.enum(BROLL_LAYOUTS).optional().describe("Where it will sit, if not full screen."),
        exclude: z.array(z.string()).optional(), limit: z.number().int().max(12).optional(),
      }, safe(async (a) => {
        const results = await d.library.search(owner, a);
        if (!results.length) {
          d.library.recordGap(owner, a.line);
          return text(d.library.stats(owner).shots ? "Nothing matched. This gap was recorded." : "The B-roll library is empty.");
        }
        return text(results);
      })),
      tool("browse_library", "Show the library's category tree. Pass a path to go deeper or list shots.", { path: z.string().optional() }, safe(async (a) => {
        const branches = d.library.tree(owner, a.path ?? "");
        return text({ branches, shots: a.path ? d.library.browse(owner, a.path) : [] });
      })),
      tool("view_filmstrip", "See a shot's real frames. Use it before committing to a shot that matters.", { shotId: z.string() }, safe(async (a) => (d.library.mustSeeShot(owner, a.shotId), { content: [{ type: "image", data: d.library.filmstripData(a.shotId), mimeType: "image/jpeg" }] }))),
      tool("find_similar", "Find shots that look like this one. Runs on this Mac.", { shotId: z.string(), limit: z.number().int().max(12).optional() }, safe(async (a) => text(d.library.similar(owner, a.shotId, a.limit)))),
      tool("use_clip", "Take a library shot for a spoken line. Returns the file and the part of it to use, for your plan, and records the pick so the library learns this user's taste.", { shotId: z.string(), line: z.string() }, safe(async (a) => {
        const s = shotFor(a.shotId);
        d.library.logChoice(owner, a.line, a.shotId, true, id);
        return text({ path: s.path, from: s.t0, to: s.t1, seconds: Number((s.t1 - s.t0).toFixed(2)), shows: s.card?.summary ?? null });
      })),
      tool("log_choice", "Record that a shot was wrong for a line, so it ranks lower next time.", { shotId: z.string(), line: z.string() }, safe(async (a) => {
        d.library.mustSeeShot(owner, a.shotId);
        d.library.logChoice(owner, a.line, a.shotId, false, id);
        return text("Recorded.");
      })),

    ],
  });
}

/** Builds every tool server a chat can use. Connections are per chat, so one never sees another's work. */
export async function mcpFor(chat: ChatRow, deps: Deps): Promise<Record<string, McpServerConfig>> {
  const servers: Record<string, McpServerConfig> = { dojo: dojoServer(chat, deps) };
  // Hearing comes with the editing brain: its own copy of Earshot, with the models it fetched at install.
  if (mindInstalled()) servers.earshot = { type: "stdio", command: mindPython()!, args: ["-m", "earshot", "mcp"], env: { EARSHOT_THREADS: "3", EARSHOT_HOME: join(mindDir(), "vendor/earshot/.cache") } };
  // The key reaches Claude Code in its environment, never on a command line. See `epidemicEnv`.
  // Each person brings their own Epidemic key, because its licence can't be shared.
  if (await secrets.has(deps.epidemicKey(chat))) servers.epidemic = { type: "http", url: EPIDEMIC_URL, headers: { Authorization: "Bearer ${DOJO_EPIDEMIC_KEY}" } };
  // Each person connects Envato themselves, since an Elements licence belongs to whoever downloads.
  if (deps.envato(chat)) servers.envato = { type: "http", url: ENVATO_URL };
  // DaVinci Resolve's own MCP server, when the person connected it and Resolve Studio is on this Mac.
  const resolveServer = resolveMcp();
  if (resolveServer && deps.resolve?.(chat)) servers.resolve = { type: "stdio", command: resolveServer, args: [] };
  // Scrape Creators spends the person's own credits, so it joins a chat only when they turned it on.
  if (chat.owner_id && deps.scrape(chat) && (await secrets.has(scrapeKeyFor(chat.owner_id)))) servers.scrapecreators = { type: "http", url: SCRAPE_MCP, headers: { "x-api-key": "${DOJO_SCRAPECREATORS_KEY}" } };
  return servers;
}

export const epidemicEnv = async (keyName: string): Promise<Record<string, string>> => {
  const key = await secrets.get(keyName);
  return key ? { DOJO_EPIDEMIC_KEY: key } : {};
};

/** The person's Scrape Creators key, for a chat that has the tools turned on. */
export const scrapeEnv = async (memberId: string | null, on: boolean): Promise<Record<string, string>> => {
  if (!memberId || !on) return {};
  const key = await secrets.get(scrapeKeyFor(memberId));
  return key ? { DOJO_SCRAPECREATORS_KEY: key } : {};
};
