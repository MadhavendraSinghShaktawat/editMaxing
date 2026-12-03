import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DOJO_HOME = mkdtempSync(join(tmpdir(), "dojo-styles-"));
const { Bus } = await import("../src/bus.ts");
const { DIRS } = await import("../src/config.ts");
const { Database } = await import("../src/db.ts");
const { Files } = await import("../src/files.ts");
const { similarity, tokens } = await import("../src/memory.ts");
const { Styles, slugOf } = await import("../src/styles.ts");
const { Access } = await import("../src/team/access.ts");
const { Team } = await import("../src/team/team.ts");

for (const d of Object.values(DIRS)) mkdirSync(d, { recursive: true });

function studio() {
  const db = new Database(join(mkdtempSync(join(tmpdir(), "dojo-styles-db-")), "dojo.db"));
  const bus = new Bus();
  const team = new Team(db, bus);
  const styles = new Styles(db, bus, new Files(db));
  styles.access = new Access(db, team);
  return { db, styles, owner: team.ownerViewer() };
}

test("similar rules match, so the same lesson isn't saved twice", () => {
  assert.ok(similarity(tokens("fewer zooms on faces please"), tokens("too many zooms on faces")) >= 0.5);
  assert.ok(similarity(tokens("keep captions lower third"), tokens("music should duck under speech")) < 0.2);
});

test("a style taught in a chat is ready to use, belongs to its teacher, and can be renamed", () => {
  const s = studio();
  const id = s.styles.create(s.owner.id, "Calm studio", { summary: "Cream canvas, one orange accent.", colors: ["#F4EFE6"] }, []);
  const view = s.styles.get(id);
  assert.equal(view.status, "approved", "there is no draft to approve");
  assert.equal(view.ownerId, s.owner.id);
  assert.equal(view.access, "own");
  assert.deepEqual(s.styles.list(s.owner.id).map((v) => v.id), [id]);
  assert.equal(s.styles.update(s.owner, id, { name: "  Warm studio " }).name, "Warm studio");
  assert.equal(slugOf("Warm Studio — v2!"), "warm-studio-v2");
});

test("someone else's style is invisible until it's shared", () => {
  const s = studio();
  const ana = randomUUID();
  s.db.run("INSERT INTO members (id, name, role, webauthn_id, created_at) VALUES (?, 'Ana', 'editor', ?, ?)", ana, randomUUID(), Date.now());
  const id = s.styles.create(s.owner.id, "Owner look", { summary: "x" }, []);
  assert.equal(s.styles.canUse(ana, id), false);
  assert.deepEqual(s.styles.list(ana), []);
  s.db.run("INSERT INTO shares (resource_type, resource_id, grantee, permission, created_at) VALUES ('style', ?, ?, 'use', ?)", id, ana, Date.now());
  assert.equal(s.styles.canUse(ana, id), true);
  assert.equal(s.styles.list(ana)[0].access, "use");
});

test("deleting a style takes everything the brain learned about it with it", () => {
  const s = studio();
  const id = s.styles.create(s.owner.id, "Short lived", { summary: "x" }, []);
  const kit = join(DIRS.styles, id, "mind");
  mkdirSync(kit, { recursive: true });
  writeFileSync(join(kit, "style.md"), "# Style\n");
  s.styles.remove(s.owner, id);
  assert.equal(existsSync(join(DIRS.styles, id)), false);
  assert.throws(() => s.styles.get(id), /no longer exists/);
});
