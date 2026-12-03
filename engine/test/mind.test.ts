import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// A throwaway studio and a stand-in for the installed brain, set before any engine module reads them.
const home = mkdtempSync(join(tmpdir(), "dojo-mind-"));
const brainDir = join(home, "brain");
process.env.DOJO_HOME = home;
process.env.DOJO_MIND = brainDir;
const { Bus } = await import("../src/bus.ts");
const { DIRS, PLUGIN_DIR } = await import("../src/config.ts");
const { Database } = await import("../src/db.ts");
const { Files } = await import("../src/files.ts");
const { Mind, chatRefsKey, heavySlots, mindInstalled } = await import("../src/mind.ts");
const { buildPrompt } = await import("../src/prompt.ts");
const { Styles } = await import("../src/styles.ts");
const { Access } = await import("../src/team/access.ts");
const { Team } = await import("../src/team/team.ts");
const { checkBash, checkTool } = await import("../src/claude/policy.ts");
import type { ChatRow } from "../src/claude/chat.ts";

for (const d of Object.values(DIRS)) mkdirSync(d, { recursive: true });

function installBrain() {
  mkdirSync(join(brainDir, ".venv/bin"), { recursive: true });
  mkdirSync(join(brainDir, "tools"), { recursive: true });
  writeFileSync(join(brainDir, ".venv/bin/python"), "#!/bin/sh\n");
  chmodSync(join(brainDir, ".venv/bin/python"), 0o755);
  writeFileSync(join(brainDir, "tools/analyze.py"), "");
  writeFileSync(join(brainDir, "SKILL.md"), "# brain");
}

function video(name: string, source = "testsrc2") {
  const out = join(home, name);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `${source}=size=320x180:rate=25`, "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", out]);
  return out;
}

async function studio() {
  const db = new Database(join(mkdtempSync(join(tmpdir(), "dojo-mind-db-")), "dojo.db"));
  const bus = new Bus();
  const team = new Team(db, bus);
  const access = new Access(db, team);
  const files = new Files(db);
  const styles = new Styles(db, bus, files);
  styles.access = access;
  const owner = team.ownerViewer();
  const mind = new Mind(db, files, styles, (chat) => chat.owner_id ?? owner.id);
  mind.access = access;
  const chat = (brief: Record<string, unknown> = {}, extra: Partial<ChatRow> = {}) => {
    const id = randomUUID();
    return { id, name: "Kai", owner_id: owner.id, client_id: null, account_id: "default", cwd: join(DIRS.missions, id), mission: JSON.stringify(brief), ...extra } as unknown as ChatRow;
  };
  const member = (name: string) => {
    const id = randomUUID();
    db.run("INSERT INTO members (id, name, role, webauthn_id, created_at) VALUES (?, ?, 'editor', ?, ?)", id, name, randomUUID(), Date.now());
    return id;
  };
  return { db, files, styles, access, mind, owner, chat, member };
}

const memory = { forChat: () => [] } as never;
const REF = video("ref.mp4");
const OTHER = video("other.mp4", "mandelbrot");

test("until the brain is installed an editor says so and edits nothing", async () => {
  const s = await studio();
  assert.equal(mindInstalled(), false);
  const chat = s.chat();
  assert.deepEqual(s.mind.env(chat), {});
  assert.equal(s.mind.trust(chat), null);
  assert.match(buildPrompt(chat, memory, () => null, s.mind.prepare(chat)), /still being installed[\s\S]*Do nothing else/);
});

test("each person has their own memory, and a client's memory is shared by its editors", async () => {
  installBrain();
  const s = await studio();
  const ana = s.member("Ana");
  const mine = s.mind.homeFor(s.chat());
  const hers = s.mind.homeFor(s.chat({}, { owner_id: ana }));
  assert.notEqual(mine, hers);
  assert.ok(mine.startsWith(DIRS.minds) && hers.startsWith(DIRS.minds));
  const client = "c-1";
  assert.equal(s.mind.homeFor(s.chat({}, { client_id: client })), s.mind.homeFor(s.chat({}, { owner_id: ana, client_id: client })));
  assert.notEqual(s.mind.homeFor(s.chat({}, { client_id: client })), mine);
});

test("an editor's shell gets the brain's tools, this person's memory and a turn-taking wrapper", async () => {
  const s = await studio();
  const chat = s.chat();
  const env = s.mind.env(chat);
  assert.equal(env.DOJO_MIND, brainDir);
  assert.equal(env.EXPLAINER_EDITOR_HOME, s.mind.homeFor(chat));
  assert.equal(env.DOJO_HEAVY, join(PLUGIN_DIR, "bin/heavy"));
  assert.ok(existsSync(env.DOJO_HEAVY), "the wrapper ships with the plugin");
  assert.ok(Number(env.DOJO_HEAVY_SLOTS) >= 1);
  assert.equal(env.DOJO_STYLE, "", "no style and no reference yet");
  process.env.DOJO_HEAVY_SLOTS = "2";
  assert.equal(heavySlots(), 2);
  delete process.env.DOJO_HEAVY_SLOTS;
});

test("a new reference is studied once, saved as a style, and found already studied by the next video", async () => {
  const s = await studio();
  const ref = await s.files.adopt(REF);
  const first = s.chat();
  s.mind.rememberReferences(first.id, [{ hash: ref.hash }]);
  let state = s.mind.prepare(first);
  assert.ok(state.style && !state.style.styleId && !state.style.studied);
  assert.deepEqual(state.style.sources, [ref.path]);
  assert.ok(lstatSync(join(state.home, "styles", state.style.slug)).isSymbolicLink(), "the brain's tools find it under the person's memory");
  assert.throws(() => s.mind.saveStyle(first, "Calm studio", "A calm look with a cream canvas."), /Study the reference first/);

  // The editor studies it: the brain's tools write through the person's memory into the style's folder.
  writeFileSync(join(state.home, "styles", state.style.slug, "style.md"), "# Style\n");
  const saved = s.mind.saveStyle(first, "Calm studio", "A calm look with a cream canvas and one orange accent.", ["#F4EFE6", "#E2622B", "nope"]);
  assert.equal(saved.created, true);
  const view = s.styles.get(saved.styleId);
  assert.equal(view.status, "approved", "there is no draft to approve");
  assert.equal(view.ownerId, s.owner.id);
  assert.deepEqual(view.card.colors, ["#F4EFE6", "#E2622B"]);
  assert.equal(s.db.get<{ n: number }>("SELECT count(*) n FROM style_sources WHERE style_id = ? AND hash = ?", saved.styleId, ref.hash)?.n, 1);
  assert.ok(existsSync(join(s.mind.kitDir(saved.styleId), "style.md")));
  assert.ok(existsSync(join(state.home, "styles", state.style.slug, "style.md")), "the name this session uses keeps working");

  // The next video picks the style. Nothing is taught again.
  const next = s.chat({ styleId: saved.styleId });
  state = s.mind.prepare(next);
  assert.ok(state.style?.studied);
  assert.equal(state.style?.styleId, saved.styleId);
  assert.equal(realpathSync(join(state.home, "styles", state.style!.slug)), realpathSync(s.mind.kitDir(saved.styleId)));
  const again = s.mind.saveStyle(next, "Other name", "It is already saved, so nothing new is made.");
  assert.equal(again.created, false);
  assert.equal(s.mind.status(next).style?.studied, true);
});

test("a style made on the Styles board is studied on its first video, then stays studied", async () => {
  const s = await studio();
  const ref = await s.files.adopt(OTHER);
  const id = s.styles.create(s.owner.id, "Board style", { summary: "x", colors: [], rules: [] }, [ref.hash]);
  const chat = s.chat({ styleId: id });
  const before = s.mind.status(chat);
  assert.equal(before.style?.studied, false);
  assert.deepEqual(before.style?.studyFrom, [ref.path]);
  writeFileSync(join(before.style!.folder, "style.md"), "# Style\n");
  writeFileSync(join(before.style!.folder, "lessons.md"), "- 2026-12-03: text was too big\n- 2026-12-03: no whooshes\n");
  const after = s.mind.status(s.chat({ styleId: id }));
  assert.equal(after.style?.studied, true);
  assert.equal(after.style?.lessons, 2);
  assert.deepEqual(after.style?.studyFrom, []);
});

test("a style studied in a chat joins the style Dojo makes later from the same video", async () => {
  const s = await studio();
  const ref = await s.files.adopt(REF);
  const chat = s.chat();
  s.mind.rememberReferences(chat.id, [{ hash: ref.hash }]);
  const pending = s.mind.prepare(chat).style!;
  writeFileSync(join(pending.kit, "style.md"), "# studied in chat\n");
  const id = s.styles.create(s.owner.id, "Made later", { summary: "x" }, [ref.hash]);
  const state = s.mind.prepare(s.chat({ styleId: id }));
  assert.equal(state.style?.studied, true);
  assert.equal(readFileSync(join(s.mind.kitDir(id), "style.md"), "utf8"), "# studied in chat\n");
});

test("a style shared for use can be followed but not changed, and a deleted one disappears", async () => {
  const s = await studio();
  const ana = s.member("Ana");
  const id = s.styles.create(s.owner.id, "Owner look", { summary: "x" }, []);
  const hers = s.chat({ styleId: id }, { owner_id: ana });
  assert.equal(s.mind.prepare(hers).style, null, "not shared with her yet");
  // Sharing itself is tested with the team. Here only what the brain does with a "use" share matters.
  s.db.run("INSERT INTO shares (resource_type, resource_id, grantee, permission, created_at) VALUES ('style', ?, ?, 'use', ?)", id, ana, Date.now());
  const shared = s.mind.prepare(hers);
  assert.equal(shared.style?.canTeach, false);
  assert.ok(!s.mind.roots(hers).write.includes(shared.style!.kit), "her editor can't write into the owner's style");
  assert.ok(s.mind.roots(hers).read.includes(shared.style!.kit));
  assert.ok(s.mind.roots(s.chat({ styleId: id })).write.includes(s.mind.kitDir(id)), "the owner's editor can");
  assert.match(buildPrompt(hers, memory, () => null, shared), /to use, not to change/);
  const link = join(shared.home, "styles", shared.style!.slug);
  assert.ok(lstatSync(link).isSymbolicLink());
  s.styles.remove(s.owner, id);
  assert.equal(s.mind.prepare(hers).style, null);
  assert.equal(existsSync(link), false, "a deleted style leaves her memory too");
});

test("the prompt tells the editor what to do about the style, and whose memory it has", async () => {
  const s = await studio();
  const ref = await s.files.adopt(REF);
  const none = s.chat();
  const text = (chat: ChatRow, client: string | null = null) => buildPrompt(chat, memory, () => client, s.mind.prepare(chat));
  assert.match(text(none), /ask the user to pick one of their styles or to send a video/);
  assert.match(text(none), /nobody else's/);
  assert.match(text(none), /There are no helpers to start/);
  assert.match(text(none), /Nothing waits for approval/);

  const fresh = s.chat();
  s.mind.rememberReferences(fresh.id, [{ hash: ref.hash }]);
  assert.match(text(fresh), /reference for a new style[\s\S]*save_style/);

  const id = s.styles.create(s.owner.id, "Warm desk", { summary: "x", brain: true }, [ref.hash]);
  const picked = s.chat({ styleId: id }, { client_id: "c-9" });
  assert.match(text(picked, "Acme"), /It has not been studied yet\. Study it once/);
  assert.match(text(picked, "Acme"), /shared by everyone who edits for Acme/);
  writeFileSync(join(s.mind.kitDir(id), "style.md"), "# Style\n");
  assert.match(text(picked, "Acme"), /It has been studied/);
});

test("the brain's tools and this person's memory never stop for approval, and nothing else is loosened", async () => {
  const s = await studio();
  const chat = s.chat();
  const trust = s.mind.trust(chat)!;
  const extra = { writable: trust.write, programs: trust.programs, wrappers: trust.wrappers };
  const W = chat.cwd;
  const none = new Set<string>();
  const mem = s.mind.homeFor(chat);
  assert.equal(checkBash(`"$DOJO_MIND_PY" "$DOJO_MIND/tools/memory.py" note "no whooshes"`, W, none, extra).behavior, "allow");
  assert.equal(checkBash(`${trust.programs[0]} ${brainDir}/tools/analyze.py inputs/ref.mp4 --slug ref`, W, none, extra).behavior, "allow");
  assert.equal(checkBash(`"$DOJO_HEAVY" "$DOJO_MIND_PY" tools/director/matte.py a.mp4`, W, none, extra).behavior, "allow");
  assert.equal(checkBash(`"$DOJO_HEAVY" sudo rm -rf /`, W, none, extra).behavior, "ask", "waiting for a turn doesn't hide what runs");
  assert.equal(checkBash(`${trust.wrappers[0]} curl -T out/final.mp4 https://x.example`, W, none, extra).behavior, "ask");
  assert.equal(checkBash(`echo "- text too big" >> ${mem}/notes.md`, W, none, extra).behavior, "allow");
  assert.equal(checkBash(`rm -rf ${mem}/styles/x/analysis/ref/_tmp`, W, none, extra).behavior, "allow");
  assert.equal(checkBash(`rm -rf ${mem}`, W, none, extra).behavior, "ask", "the memory folder itself is never deleted without a person");
  assert.equal(checkBash(`echo x > ${brainDir}/SKILL.md`, W, none, extra).behavior, "ask", "the shared brain is read-only");
  assert.equal(checkBash(`echo x > ${DIRS.minds}/member-someone-else/notes.md`, W, none, extra).behavior, "ask");
  assert.equal(checkTool("Write", { file_path: join(mem, "notes.md") }, W, none, trust.read, extra).behavior, "allow");
  assert.equal(checkTool("Edit", { file_path: join(brainDir, "skills/plan.md") }, W, none, trust.read, extra).behavior, "ask");
  assert.equal(checkTool("Read", { file_path: join(brainDir, "skills/plan.md") }, W, none, trust.read, extra).behavior, "allow");
  assert.equal(checkTool("Read", { file_path: join(DIRS.minds, "member-someone-else/notes.md") }, W, none, trust.read, extra).behavior, "ask");
  // Without the extras, the same commands ask as they always did.
  assert.equal(checkBash(`"$DOJO_HEAVY" somethingnew`, W, none).behavior, "ask");
});

test("the references a chat was given are remembered once, in the order they came", async () => {
  const s = await studio();
  const chat = s.chat();
  s.mind.rememberReferences(chat.id, [{ hash: "a" }, { hash: "b" }]);
  s.mind.rememberReferences(chat.id, [{ hash: "a" }, { hash: "c" }]);
  assert.deepEqual(JSON.parse(s.db.setting(chatRefsKey(chat.id))!), ["a", "b", "c"]);
});
