import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Bus } from "../src/bus.ts";
import { CONTINUE_PROMPT, MAX_RESTART_CONTINUATIONS, recentRestarts } from "../src/claude/chat.ts";
import { Database } from "../src/db.ts";
import { Jobs } from "../src/jobs.ts";

test("a cut-off turn continues with T3 Code's wording", () => {
  assert.match(CONTINUE_PROMPT, /^Continue where you left off\. Your last turn was cut short/);
});

test("a chat that keeps restarting stops continuing by itself after 3 times in 5 minutes", () => {
  const now = 1_000_000_000;
  assert.equal(recentRestarts([now - 60_000, now - 120_000, now - 10 * 60_000], now).length, 2, "older restarts don't count");
  assert.ok(recentRestarts([now - 1, now - 2, now - 3], now).length >= MAX_RESTART_CONTINUATIONS);
});

test("work someone was waiting on is closed after a restart, so nothing shows as running forever", () => {
  const db = new Database(join(mkdtempSync(join(tmpdir(), "dojo-restart-")), "dojo.db"));
  const now = Date.now();
  for (const [id, kind] of [["r1", "render"], ["l1", "link.fetch"]]) db.run("INSERT INTO jobs (id, kind, status, priority, resource, payload, created_at, updated_at) VALUES (?, ?, 'running', 5, 'heavy', '{}', ?, ?)", id, kind, now, now);
  const jobs = new Jobs(db, new Bus());
  jobs.register("link.fetch", async () => new Promise(() => {}));
  jobs.resume(["link.fetch"]);
  assert.equal(db.get<{ status: string }>("SELECT status FROM jobs WHERE id = 'r1'")!.status, "cancelled");
  assert.notEqual(db.get<{ status: string }>("SELECT status FROM jobs WHERE id = 'l1'")!.status, "cancelled", "resumable work carries on");
});
