import type { ChatRow } from "./claude/chat.ts";
import { findBin } from "./config.ts";
import type { Database } from "./db.ts";
import { json } from "./db.ts";
import type { Files } from "./files.ts";
import { dHash, probe } from "./lib/media.ts";
import { runBinary } from "./lib/proc.ts";
import type { Styles } from "./styles.ts";

/**
 * A reference shared in a chat is either a style the person already taught (the same file, or the
 * same video downloaded again) or a new one, which the editor studies once and saves.
 */

export type ReferenceState =
  | { hash: string; state: "known"; styleId: string; styleName: string; status: string; match: "exact" | "similar" }
  | { hash: string; state: "study" }
  | { hash: string; state: "skipped"; reason: string };

export type Print = { duration: number; frames: string[] };

/** Below this, a reference is almost always a broken download rather than a video. */
export const MIN_REFERENCE_SECONDS = 3;
export const PRINT_FRAMES = 8;

const PRINT_W = 64;
const PRINT_H = 36;

/** One 64-bit difference hash at each of eight evenly spaced moments. Survives re-encoding and resizing. */
export async function videoPrint(path: string, duration: number, signal?: AbortSignal): Promise<Print> {
  const ffmpeg = findBin("ffmpeg");
  if (!ffmpeg) throw new Error("ffmpeg is missing");
  const frames: string[] = [];
  for (let i = 0; i < PRINT_FRAMES; i++) {
    const t = (duration * (i + 0.5)) / PRINT_FRAMES;
    const raw = await runBinary(ffmpeg, ["-loglevel", "error", "-ss", t.toFixed(3), "-i", path, "-frames:v", "1", "-an", "-vf", `scale=${PRINT_W}:${PRINT_H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], signal);
    if (raw.length >= PRINT_W * PRINT_H * 3) frames.push(dHash(raw.subarray(0, PRINT_W * PRINT_H * 3), PRINT_W, PRINT_H));
  }
  return { duration, frames };
}

const bits = (n: number) => {
  let c = 0;
  for (let v = n >>> 0; v; v &= v - 1) c++;
  return c;
};

export function hamming(a: string, b: string) {
  return bits(Number.parseInt(a.slice(0, 8), 16) ^ Number.parseInt(b.slice(0, 8), 16)) + bits(Number.parseInt(a.slice(8, 16), 16) ^ Number.parseInt(b.slice(8, 16), 16));
}

/** The same video: about the same length, and most of its moments look alike. */
export function samePrint(a: Print, b: Print) {
  if (Math.abs(a.duration - b.duration) > Math.max(0.5, 0.02 * Math.max(a.duration, b.duration))) return false;
  const n = Math.min(a.frames.length, b.frames.length);
  if (n < PRINT_FRAMES - 2) return false;
  let alike = 0;
  for (let i = 0; i < n; i++) if (hamming(a.frames[i], b.frames[i]) <= 10) alike++;
  return alike >= n - 2;
}

export class References {
  private db: Database;
  private files: Files;
  private styles: Styles;
  private ownerOf: (chat: ChatRow) => string;

  constructor(db: Database, files: Files, styles: Styles, ownerOf: (chat: ChatRow) => string) {
    this.db = db;
    this.files = files;
    this.styles = styles;
    this.ownerOf = ownerOf;
  }

  /** A video's print, measured once and kept. */
  async print(hash: string, signal?: AbortSignal): Promise<Print | null> {
    const row = this.db.get<{ duration: number; frames: string }>("SELECT duration, frames FROM video_prints WHERE hash = ?", hash);
    if (row) return { duration: row.duration, frames: json<string[]>(row.frames, []) };
    let file;
    try {
      file = this.files.get(hash);
    } catch {
      return null;
    }
    if (file.kind !== "video") return null;
    const duration = (file.meta as { duration?: number }).duration ?? (await probe(file.path)).duration;
    if (!(duration > 0)) return null;
    const p = await videoPrint(file.path, duration, signal);
    if (p.frames.length < PRINT_FRAMES - 2) return null;
    this.db.run("INSERT OR REPLACE INTO video_prints (hash, duration, frames, created_at) VALUES (?, ?, ?, ?)", hash, p.duration, JSON.stringify(p.frames), Date.now());
    return p;
  }

  /** The style this person can use that was learned from this video: the same file first, then the same video. Approved ones win. */
  async known(memberId: string, hash: string, signal?: AbortSignal) {
    const order = "ORDER BY t.status = 'approved' DESC, t.updated_at DESC";
    const exact = this.db.all<{ style_id: string }>(`SELECT s.style_id FROM style_sources s JOIN styles t ON t.id = s.style_id WHERE s.hash = ? ${order}`, hash).find((r) => this.styles.canUse(memberId, r.style_id));
    if (exact) return { styleId: exact.style_id, match: "exact" as const };
    const mine = await this.print(hash, signal).catch(() => null);
    if (!mine) return null;
    const near = this.db.all<{ style_id: string; duration: number; frames: string }>(
      `SELECT s.style_id, p.duration, p.frames FROM style_sources s JOIN video_prints p ON p.hash = s.hash JOIN styles t ON t.id = s.style_id WHERE s.hash != ? AND abs(p.duration - ?) <= max(0.5, ? * 0.02) ${order}`,
      hash, mine.duration, mine.duration,
    );
    const hit = near.find((r) => this.styles.canUse(memberId, r.style_id) && samePrint(mine, { duration: r.duration, frames: json<string[]>(r.frames, []) }));
    return hit ? { styleId: hit.style_id, match: "similar" as const } : null;
  }

  /** Says what each reference is: a style already taught, or a new one to study. Never throws for one bad reference. */
  async ensure(chat: ChatRow, refs: { hash: string; tags?: string[] }[], signal?: AbortSignal): Promise<ReferenceState[]> {
    const owner = this.ownerOf(chat);
    const out: ReferenceState[] = [];
    const seen = new Set<string>();
    for (const r of refs) {
      if (seen.has(r.hash)) continue;
      seen.add(r.hash);
      try {
        out.push(await this.one(owner, r.hash, signal));
      } catch (e) {
        if (signal?.aborted) throw e;
        out.push({ hash: r.hash, state: "skipped", reason: `It couldn't be checked against your library (${(e as Error).message}).` });
      }
    }
    return out;
  }

  private async one(owner: string, hash: string, signal?: AbortSignal): Promise<ReferenceState> {
    const file = this.files.get(hash);
    if (file.kind !== "video") return { hash, state: "skipped", reason: "It isn't a video, so there's no style to learn." };
    const duration = (file.meta as { duration?: number }).duration ?? (await probe(file.path)).duration;
    if (duration < MIN_REFERENCE_SECONDS) return { hash, state: "skipped", reason: `It's only ${duration.toFixed(1)} s long, which usually means a broken download, so it wasn't saved as a style.` };
    const known = await this.known(owner, hash, signal);
    if (known) {
      const style = this.styles.get(known.styleId);
      // A copy of a known video points at the same style from now on, so the next match is exact.
      if (known.match === "similar" && style.ownerId === owner) this.db.run("INSERT OR IGNORE INTO style_sources (style_id, hash) VALUES (?, ?)", known.styleId, hash);
      return { hash, state: "known", styleId: style.id, styleName: style.name, status: style.status, match: known.match };
    }
    await this.print(hash, signal).catch(() => null);
    return { hash, state: "study" };
  }

  /** Prints for every learned source that doesn't have one yet, so older styles match re-downloads too. */
  async backfill(signal?: AbortSignal) {
    const missing = this.db.all<{ hash: string }>("SELECT DISTINCT s.hash FROM style_sources s LEFT JOIN video_prints p ON p.hash = s.hash WHERE p.hash IS NULL");
    for (const m of missing) {
      if (signal?.aborted) return;
      await this.print(m.hash, signal).catch(() => null);
    }
  }
}

/** How the editor reads each reference's state, next to the attachment it describes. */
export function describeReference(s: ReferenceState) {
  if (s.state === "study") return "a new style. Study it with the editing brain before you edit, then save it with save_style so it never has to be taught again.";
  if (s.state === "known") return `already saved as the style "${s.styleName}"${s.match === "similar" ? ", learned from another copy of this video" : ""}. brain_status says whether it has been studied.`;
  return `not usable as a style: ${s.reason}`;
}
