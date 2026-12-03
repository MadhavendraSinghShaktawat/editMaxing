import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// The file store lives in a throwaway home, set before any engine module reads it.
const home = mkdtempSync(join(tmpdir(), "dojo-refs-"));
process.env.DOJO_HOME = home;
const { Bus } = await import("../src/bus.ts");
const { Database } = await import("../src/db.ts");
const { Files } = await import("../src/files.ts");
const { Styles } = await import("../src/styles.ts");
const { Access } = await import("../src/team/access.ts");
const { Team } = await import("../src/team/team.ts");
const { References, describeReference, hamming, samePrint } = await import("../src/references.ts");
const { mkdirSync } = await import("node:fs");
const { DIRS } = await import("../src/config.ts");
import type { ChatRow } from "../src/claude/chat.ts";

for (const d of Object.values(DIRS)) mkdirSync(d, { recursive: true });

/** A short synthetic video. The same source at another size and quality is the same video in different bytes. */
function video(name: string, source: string, seconds: number, size = "320x180", crf = "28") {
  const out = join(home, name);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `${source}=size=${size}:rate=25`, "-t", String(seconds), "-c:v", "libx264", "-crf", crf, "-pix_fmt", "yuv420p", out]);
  return out;
}

async function studio() {
  const db = new Database(join(mkdtempSync(join(tmpdir(), "dojo-refs-db-")), "dojo.db"));
  const bus = new Bus();
  const team = new Team(db, bus);
  const access = new Access(db, team);
  const files = new Files(db);
  const styles = new Styles(db, bus, files);
  styles.access = access;
  const owner = team.ownerViewer();
  const refs = new References(db, files, styles, (chat) => chat.owner_id ?? owner.id);
  const chat = (ownerId = owner.id) => ({ id: randomUUID(), owner_id: ownerId, account_id: "default", mission: JSON.stringify({ locale: "en-US" }) }) as unknown as ChatRow;
  const style = (ownerId: string, hash: string, status = "draft") => {
    const id = randomUUID();
    db.run("INSERT INTO styles (id, name, status, card, source_hash, created_at, updated_at, owner_id) VALUES (?, ?, ?, '{}', ?, ?, ?, ?)", id, `Style ${id.slice(0, 4)}`, status, hash, Date.now(), Date.now(), ownerId);
    db.run("INSERT INTO style_sources (style_id, hash) VALUES (?, ?)", id, hash);
    return id;
  };
  return { db, files, styles, refs, owner, chat, style };
}

const ORIGINAL = video("original.mp4", "testsrc2", 6);
const RECODED = video("recoded.mp4", "testsrc2", 6, "640x360", "18");
const OTHER = video("other.mp4", "mandelbrot", 6);
const SHORT = video("short.mp4", "testsrc2", 2);

test("frame hashes count differing bits, and a print matches only the same video", () => {
  assert.equal(hamming("0000000000000000", "0000000000000000"), 0);
  assert.equal(hamming("ffffffff00000000", "0000000000000000"), 32);
  assert.equal(hamming("0000000000000003", "0000000000000000"), 2);
  const a = { duration: 30, frames: Array(8).fill("00000000000000ff") };
  assert.equal(samePrint(a, { duration: 30.3, frames: Array(8).fill("00000000000000f0") }), true);
  assert.equal(samePrint(a, { duration: 40, frames: a.frames }), false, "a different length is a different video");
  assert.equal(samePrint(a, { duration: 30, frames: Array(8).fill("ffffffff00000000") }), false);
});

test("a reference the person already taught brings its style", async () => {
  const s = await studio();
  const f = await s.files.fromPath(ORIGINAL, "original.mp4");
  const id = s.style(s.owner.id, f.hash, "approved");
  const [state] = await s.refs.ensure(s.chat(), [{ hash: f.hash }]);
  assert.deepEqual({ ...state, styleName: undefined }, { hash: f.hash, state: "known", styleId: id, styleName: undefined, status: "approved", match: "exact" });
  assert.match(describeReference(state), /already saved as the style/);
});

test("the same video downloaded again matches its style, and is remembered as a source", async () => {
  const s = await studio();
  const a = await s.files.fromPath(ORIGINAL, "original.mp4");
  const b = await s.files.fromPath(RECODED, "recoded.mp4");
  assert.notEqual(a.hash, b.hash);
  const id = s.style(s.owner.id, a.hash);
  await s.refs.backfill();
  const [state] = await s.refs.ensure(s.chat(), [{ hash: b.hash }]);
  assert.equal(state.state, "known");
  assert.equal(state.state === "known" && state.match, "similar");
  assert.ok(s.db.get("SELECT 1 AS x FROM style_sources WHERE style_id = ? AND hash = ?", id, b.hash), "the copy now matches exactly next time");
});

test("a new reference is the editor's to study, once, and nothing learns it in the background", async () => {
  const s = await studio();
  const fresh = await s.files.fromPath(OTHER, "other.mp4");
  const [first, ...rest] = await s.refs.ensure(s.chat(), [{ hash: fresh.hash }, { hash: fresh.hash }]);
  assert.equal(first.state, "study");
  assert.equal(rest.length, 0, "the same video twice counts once");
  assert.match(describeReference(first), /save_style/);
  assert.equal(s.db.get<{ n: number }>("SELECT count(*) n FROM jobs")?.n, 0);
  assert.ok(s.db.get("SELECT 1 AS x FROM video_prints WHERE hash = ?", fresh.hash), "its print is kept, so a later copy of it matches the saved style");
});

test("someone else's unshared style stays private, so the reference is new to this person", async () => {
  const s = await studio();
  const editor = randomUUID();
  s.db.run("INSERT INTO members (id, name, role, webauthn_id, created_at) VALUES (?, 'Ed', 'editor', ?, ?)", editor, randomUUID(), Date.now());
  const f = await s.files.fromPath(ORIGINAL, "original.mp4");
  s.style(s.owner.id, f.hash, "approved");
  const [state] = await s.refs.ensure(s.chat(editor), [{ hash: f.hash }]);
  assert.equal(state.state, "study");
});

test("a broken download is refused with a reason", async () => {
  const s = await studio();
  const short = await s.files.fromPath(SHORT, "short.mp4");
  const [tiny] = await s.refs.ensure(s.chat(), [{ hash: short.hash }]);
  assert.equal(tiny.state, "skipped");
  assert.match(tiny.state === "skipped" ? tiny.reason : "", /broken download/);
});

test("removing a style forgets its sources, so sharing the video again is a new style", async () => {
  const s = await studio();
  const f = await s.files.fromPath(ORIGINAL, "original.mp4");
  const id = s.style(s.owner.id, f.hash);
  s.db.run("DELETE FROM styles WHERE id = ?", id);
  assert.equal(s.db.get("SELECT 1 AS x FROM style_sources WHERE style_id = ?", id), undefined);
  const [state] = await s.refs.ensure(s.chat(), [{ hash: f.hash }]);
  assert.equal(state.state, "study");
});
