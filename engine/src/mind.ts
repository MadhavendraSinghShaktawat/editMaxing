import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { availableParallelism } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Brief, ChatRow } from "./claude/chat.ts";
import { DIRS, PLUGIN_DIR } from "./config.ts";
import type { Database } from "./db.ts";
import { json } from "./db.ts";
import type { Files } from "./files.ts";
import { HttpError } from "./lib/http.ts";
import type { Styles } from "./styles.ts";
import { slugOf } from "./styles.ts";

/**
 * The editing brain: the explainer-editor skill, pinned to one commit of its public repo. Dojo's
 * editors follow its method and run its tools. Only what that repo shares is installed. What it
 * learns about a person (brand answers, feedback, styles) lives in that person's own folder here.
 */
export const MIND_REPO = "https://github.com/MadhavendraSinghShaktawat/Claude-video-editing-skill-instagram-youtube.git";
export const MIND_COMMIT = "5a0e23824ab52eb979be7a517726cb00591fabd2";

/** DOJO_MIND points at a checkout that is already set up, for development. */
export const mindDir = () => process.env.DOJO_MIND ?? join(DIRS.packs, "mind");
export const mindPython = () => {
  const p = join(mindDir(), ".venv/bin/python");
  return existsSync(p) ? p : null;
};
/** Written by the installer as its last step. Its text is the commit that was installed. */
export const MIND_MARKER = ".dojo-installed";

let ready = false;
/**
 * True once the brain is fully there: its tools, its Python, and (for the copy Dojo installs) the
 * marker the installer leaves last, so an install cut off halfway never counts and starts again.
 */
export const mindInstalled = () => {
  if (ready) return true;
  if (!mindPython() || !existsSync(join(mindDir(), "tools/analyze.py")) || !existsSync(join(mindDir(), "SKILL.md"))) return false;
  if (!process.env.DOJO_MIND) {
    const marker = join(mindDir(), MIND_MARKER);
    if (!existsSync(marker) || readFileSync(marker, "utf8").trim() !== MIND_COMMIT) return false;
  }
  ready = true;
  return true;
};

/** Renders, mattes and stem separation each want most of a Mac. This many run at once; the rest wait their turn. */
export const heavySlots = () => {
  const asked = Number(process.env.DOJO_HEAVY_SLOTS);
  if (Number.isInteger(asked) && asked >= 1) return Math.min(asked, 8);
  return Math.max(1, Math.min(3, Math.floor(availableParallelism() / 6)));
};

export const chatRefsKey = (chatId: string) => `c:${chatId}:refs`;

export type MindStyle = {
  /** The name the brain's tools know this style by. Pass it as --style. */
  slug: string;
  name: string;
  styleId: string | null;
  /** The style's own folder: numbers, the brief, lessons, and any theme or script built for it. */
  kit: string;
  /** True once the brain has studied the reference and written the brief. */
  studied: boolean;
  /** False when the style is only shared for use: lessons then go to the person's notes instead. */
  canTeach: boolean;
  /** The videos to study when the style hasn't been studied yet. */
  sources: string[];
};

export type MindState = { installed: boolean; home: string; style: MindStyle | null };

type Access = { can(viewer: { id: string; name: string; role: "editor"; via: "session" }, type: "style", id: string, need: "use" | "edit"): boolean };

const isLink = (p: string) => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

export class Mind {
  private db: Database;
  private files: Files;
  private styles: Styles;
  private ownerOf: (chat: ChatRow) => string;
  access: Access | null = null;

  constructor(db: Database, files: Files, styles: Styles, ownerOf: (chat: ChatRow) => string) {
    this.db = db;
    this.files = files;
    this.styles = styles;
    this.ownerOf = ownerOf;
  }

  /** Brand answers and feedback belong to the client when the video is for one, otherwise to the person. */
  homeFor(chat: Pick<ChatRow, "owner_id" | "client_id">) {
    return join(DIRS.minds, chat.client_id ? `client-${chat.client_id}` : `member-${chat.owner_id ?? this.ownerOf(chat as ChatRow)}`);
  }

  kitDir(styleId: string) {
    return join(DIRS.styles, styleId, "mind");
  }

  /** Where a style lives before it has a place on the Styles board, keyed by the reference it came from. */
  pendingDir(hash: string) {
    return join(DIRS.minds, "new", hash);
  }

  /** The references shared in a chat, remembered so a new one can be studied and saved as a style. */
  rememberReferences(chatId: string, refs: { hash: string }[]) {
    const have = json<string[]>(this.db.setting(chatRefsKey(chatId)), []);
    const all = [...new Set([...have, ...refs.map((r) => r.hash)])];
    if (all.length !== have.length) this.db.setSetting(chatRefsKey(chatId), JSON.stringify(all));
  }

  private path(hash: string) {
    try {
      return this.files.get(hash).path;
    } catch {
      return null;
    }
  }

  private sourcesOf(styleId: string) {
    return this.db.all<{ hash: string }>("SELECT hash FROM style_sources WHERE style_id = ?", styleId).map((r) => r.hash);
  }

  /** A style deleted after the chat started is simply not there any more. */
  private usable(memberId: string, styleId: string) {
    try {
      return this.styles.canUse(memberId, styleId);
    } catch {
      return false;
    }
  }

  private canTeach(memberId: string, styleId: string) {
    // A studio with no sharing set up has one person, and every style is theirs.
    if (!this.access) return true;
    return this.access.can({ id: memberId, name: "", role: "editor", via: "session" }, "style", styleId, "edit");
  }

  /** A style studied before it had a row is moved into the style's own folder the first time it's needed. */
  private adopt(styleId: string) {
    const kit = this.kitDir(styleId);
    if (existsSync(kit)) return kit;
    mkdirSync(join(DIRS.styles, styleId), { recursive: true });
    const waiting = this.sourcesOf(styleId).map((h) => this.pendingDir(h)).find((p) => existsSync(join(p, "style.md")));
    if (waiting) renameSync(waiting, kit);
    else mkdirSync(kit, { recursive: true });
    return kit;
  }

  /**
   * Puts a style where the brain's tools look for it. Always a link, because a style's analysis runs
   * to gigabytes. On a Hub the sandbox decides who may write to it.
   */
  private place(home: string, slug: string, kit: string) {
    const at = join(home, "styles", slug);
    mkdirSync(join(home, "styles"), { recursive: true });
    if (isLink(at)) {
      // Already in place. This runs before every step an editor takes, so it must never pull a link out from under one.
      if (readlinkSync(at) === kit) return;
      unlinkSync(at);
    } else if (existsSync(at)) rmSync(at, { recursive: true, force: true });
    symlinkSync(kit, at);
  }

  /** A deleted style leaves this person's memory too, so the brain never lists or follows a style that's gone. */
  private sweep(home: string) {
    const dir = join(home, "styles");
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const at = join(dir, name);
      if (!isLink(at)) continue;
      const target = readlinkSync(at);
      const id = dirname(target) !== DIRS.styles && dirname(dirname(target)) === DIRS.styles ? basename(dirname(target)) : null;
      const gone = id ? !this.db.get("SELECT 1 FROM styles WHERE id = ?", id) : false;
      if (gone || !existsSync(at)) unlinkSync(at);
    }
  }

  /** Everything the brain needs for this chat, made ready. Safe to call any number of times. */
  prepare(chat: ChatRow): MindState {
    const home = this.homeFor(chat);
    mkdirSync(join(home, "styles"), { recursive: true });
    this.sweep(home);
    const owner = chat.owner_id ?? this.ownerOf(chat);
    const brief = json<Brief>(chat.mission, {});
    let style: MindStyle | null = null;

    if (brief.styleId && this.usable(owner, brief.styleId)) {
      let view: ReturnType<Styles["get"]> | null = null;
      try {
        view = this.styles.get(brief.styleId);
      } catch {
        // Deleted after the chat started. The edit carries on from the references it has.
      }
      if (view) {
        const kit = this.adopt(view.id);
        const canTeach = this.canTeach(owner, view.id);
        const slug = `${slugOf(view.name).slice(0, 40) || "style"}-${view.id.slice(0, 6)}`;
        this.place(home, slug, kit);
        const hashes = [...new Set([...(view.sourceHash ? [view.sourceHash] : []), ...this.sourcesOf(view.id)])];
        style = { slug, name: view.name, styleId: view.id, kit, studied: existsSync(join(kit, "style.md")), canTeach, sources: hashes.map((h) => this.path(h)).filter((p): p is string => !!p) };
      }
    }

    if (!style) {
      const refs = json<string[]>(this.db.setting(chatRefsKey(chat.id)), []);
      const paths = refs.map((h) => ({ h, p: this.path(h) })).filter((r): r is { h: string; p: string } => !!r.p);
      if (paths.length) {
        const kit = this.pendingDir(paths[0].h);
        mkdirSync(kit, { recursive: true });
        const slug = `new-${paths[0].h.slice(0, 8)}`;
        this.place(home, slug, kit);
        style = { slug, name: "", styleId: null, kit, studied: existsSync(join(kit, "style.md")), canTeach: true, sources: paths.map((r) => r.p) };
      }
    }
    return { installed: mindInstalled(), home, style };
  }

  /** What an editor's shell needs to run the brain with this chat's memory. */
  env(chat: ChatRow): Record<string, string> {
    if (!mindInstalled()) return {};
    const state = this.prepare(chat);
    mkdirSync(DIRS.locks, { recursive: true });
    return {
      DOJO_MIND: mindDir(),
      DOJO_MIND_PY: mindPython()!,
      EXPLAINER_EDITOR_HOME: state.home,
      DOJO_STYLE: state.style?.slug ?? "",
      DOJO_HEAVY: join(PLUGIN_DIR, "bin/heavy"),
      DOJO_LOCKS: DIRS.locks,
      DOJO_HEAVY_SLOTS: String(heavySlots()),
    };
  }

  /** On a Hub, the folders a teammate's editor may read and write for the brain. Nothing of anyone else's. */
  roots(chat: ChatRow) {
    if (!mindInstalled()) return { read: [], write: [] };
    const state = this.prepare(chat);
    const read = [mindDir(), state.home, ...(state.style ? [state.style.kit, ...state.style.sources] : [])];
    const write = [state.home, DIRS.locks, ...(state.style?.canTeach ? [state.style.kit] : [])];
    return { read, write };
  }

  /** What the approval rules need: using the brain's own tools and this person's memory never asks. */
  trust(chat: ChatRow) {
    if (!mindInstalled()) return null;
    return { ...this.roots(chat), programs: [mindPython()!], wrappers: [join(PLUGIN_DIR, "bin/heavy")] };
  }

  /** What the editor reads at the start of every edit: where things stand, in plain facts. */
  status(chat: ChatRow) {
    const state = this.prepare(chat);
    const brand = json<Record<string, unknown>>(existsSync(join(state.home, "brand.json")) ? readFileSync(join(state.home, "brand.json"), "utf8") : null, {});
    const notes = existsSync(join(state.home, "notes.md")) ? readFileSync(join(state.home, "notes.md"), "utf8").split("\n").filter((l) => l.startsWith("- ")).length : 0;
    const lessons = state.style && existsSync(join(state.style.kit, "lessons.md")) ? readFileSync(join(state.style.kit, "lessons.md"), "utf8").split("\n").filter((l) => l.startsWith("- ")).length : 0;
    return {
      installed: state.installed,
      memoryFor: chat.client_id ? "this client, shared by everyone who edits for them" : "this person only",
      answersSaved: Object.keys(brand).filter((k) => !k.startsWith("_")).length,
      feedbackNotes: notes,
      style: state.style && { name: state.style.name || "(new, not saved yet)", slug: state.style.slug, saved: !!state.style.styleId, studied: state.style.studied, lessons, canTeach: state.style.canTeach, folder: state.style.kit, studyFrom: state.style.studied ? [] : state.style.sources },
    };
  }

  /**
   * Turns a reference the editor just studied into a style on the Styles board, so it can be picked
   * for the next video without being taught again.
   */
  saveStyle(chat: ChatRow, name: string, summary: string, colors: string[] = []): { styleId: string; name: string; created: boolean } {
    const state = this.prepare(chat);
    if (!state.style) throw new HttpError(400, "There is no style to save: this chat has no style and no reference video.");
    if (state.style.styleId) return { styleId: state.style.styleId, name: state.style.name, created: false };
    if (!state.style.studied) throw new HttpError(400, "Study the reference first: the style folder has no style.md yet.");
    const clean = name.trim().slice(0, 80);
    if (!clean) throw new HttpError(400, "Give the style a name.");
    const owner = chat.owner_id ?? this.ownerOf(chat);
    const hashes = json<string[]>(this.db.setting(chatRefsKey(chat.id)), []);
    const id = this.styles.create(owner, clean, { summary: summary.trim().slice(0, 600), colors: colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 5), rules: [], brain: true }, hashes);
    const kit = this.kitDir(id);
    mkdirSync(join(DIRS.styles, id), { recursive: true });
    renameSync(state.style.kit, kit);
    // The name this session already uses keeps working until the chat next starts.
    this.place(state.home, state.style.slug, kit);
    return { styleId: id, name: clean, created: true };
  }
}
