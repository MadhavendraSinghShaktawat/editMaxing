import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Bus } from "./bus.ts";
import { DIRS } from "./config.ts";
import type { Database } from "./db.ts";
import { json } from "./db.ts";
import type { Files } from "./files.ts";
import { frameAt, probe } from "./lib/media.ts";
import { HttpError } from "./lib/http.ts";
import type { Access, Grant } from "./team/access.ts";
import type { Viewer } from "./team/team.ts";

/**
 * A style is a look a person taught the studio by starting a video with a reference. This file
 * keeps its place on the Styles board: name, picture, owner and who it's shared with. What the
 * editing brain knows about it lives in the style's own folder (see mind.ts).
 */

/** Older installs started with these. Nothing ships pre-made now, so unedited copies are cleared on start. */
const RETIRED_STYLES = [["Founder Calm", "Slow cuts, generous pauses, warm captions."], ["Hype Kinetic", "Fast cuts, big type, a sound on every beat."], ["Clean Studio", "Tidy zooms, screen focus, clear steps."], ["Golden Hour", "Filmic colour, ambient sound, long B-roll."]];
const RETIRED_RECIPES = [["Founder story cut", "Keep the pauses after hard truths. Use metaphor B-roll, not literal."], ["Reel from a long video", "Find the best 45 seconds. Open on the strongest claim."], ["Tutorial clean-up", "Remove every retake, zoom on each click, add chapter cards."], ["Add sound pass", "Soft whooshes on cuts, no effects under emotional lines."]];

export const slugOf = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** A style as people see it. */
export type StyleView = {
  id: string; name: string; status: string; card: Record<string, unknown>; sourceHash: string | null;
  shared: boolean; ownerId: string | null; access: "own" | "use" | "edit"; sharedWith: { grantee: string; permission: string }[];
  /** Address of this style's thumbnail image, or null when it has none. */
  thumbnail: string | null;
};

type StyleRow = { id: string; name: string; status: string; card: string; source_hash: string | null; owner_id: string | null };

export class Styles {
  private db: Database;
  private bus: Bus;
  private files: Files;

  constructor(db: Database, bus: Bus, files: Files) {
    this.db = db;
    this.bus = bus;
    this.files = files;
    for (const [name, summary] of RETIRED_STYLES) db.run("DELETE FROM styles WHERE name = ? AND source_hash IS NULL AND json_extract(card, '$.summary') = ?", name, summary);
    for (const [title, text] of RETIRED_RECIPES) db.run("DELETE FROM recipes WHERE title = ? AND text = ?", title, text);
  }

  /** Set at startup, so sharing rules live in one place. */
  access: Access | null = null;

  private toView(s: StyleRow, viewerId: string | null): StyleView {
    const sharedWith = this.access?.grants("style", s.id) ?? [];
    const granted = viewerId && s.owner_id !== viewerId ? this.access?.granted("style", s.id, viewerId) : null;
    const thumbnail = this.thumbnailPath(s.id) ? `/api/styles/${encodeURIComponent(s.id)}/thumbnail` : null;
    return { id: s.id, name: s.name, status: s.status, card: json<Record<string, unknown>>(s.card, {}), sourceHash: s.source_hash, shared: sharedWith.length > 0, ownerId: s.owner_id, access: s.owner_id === viewerId ? "own" : granted === "edit" ? "edit" : "use", sharedWith, thumbnail };
  }

  /** The frame that stands for a style, saved from its reference when the style was made. */
  thumbnailPath(id: string) {
    const saved = join(DIRS.styles, id, "thumbnail.jpg");
    return existsSync(saved) ? saved : null;
  }

  /** Styles this person can use: their own, and ones shared with them or the team. */
  list(viewerId: string) {
    const ids = new Set(this.access?.visible("style", { id: viewerId, name: "", role: "editor", via: "session" }) ?? []);
    return this.db.all<StyleRow>("SELECT * FROM styles ORDER BY created_at").filter((s) => ids.has(s.id)).map((s) => this.toView(s, viewerId));
  }

  /** One member's own styles, for admins in Settings → Users. */
  ownedBy(memberId: string) {
    return this.db.all<StyleRow>("SELECT * FROM styles WHERE owner_id = ? ORDER BY created_at", memberId).map((s) => this.toView(s, memberId));
  }

  /** Reads any style by id. Callers check access first; editors only ever get ids from their own brief. */
  get(id: string) {
    const s = this.db.get<StyleRow>("SELECT * FROM styles WHERE id = ?", id);
    if (!s) throw new HttpError(404, "That style no longer exists.");
    return this.toView(s, s.owner_id);
  }

  canUse(viewerId: string, id: string) {
    return this.access?.can({ id: viewerId, name: "", role: "editor", via: "session" }, "style", id, "use") ?? false;
  }

  private audience(id: string) {
    return this.access?.audience("style", id) ?? "admins";
  }

  /** Renames a style. Its owner, or someone it was shared with to edit, can. */
  update(viewer: Viewer, id: string, patch: { name?: string }) {
    this.access!.require(viewer, "style", id, "edit");
    const s = this.get(id);
    this.db.run("UPDATE styles SET name = ?, updated_at = ? WHERE id = ?", patch.name?.trim().slice(0, 80) || s.name, Date.now(), id);
    if (s.ownerId !== viewer.id) this.access!.audit(viewer, "style.update", id, s.ownerId);
    this.bus.emit("style", this.get(id), this.audience(id));
    return this.get(id);
  }

  remove(viewer: Viewer, id: string, asAdmin = false) {
    const s = this.get(id);
    if (!(asAdmin && (viewer.role === "owner" || viewer.role === "admin"))) this.access!.require(viewer, "style", id, "own");
    const audience = this.audience(id);
    this.db.tx(() => {
      this.db.run("DELETE FROM shares WHERE resource_type = 'style' AND resource_id = ?", id);
      this.db.run("DELETE FROM styles WHERE id = ?", id);
    });
    // Everything the brain learned about it goes with it. The reference videos themselves are untouched.
    rmSync(join(DIRS.styles, id), { recursive: true, force: true });
    if (asAdmin) this.access!.audit(viewer, "style.remove", id, s.ownerId, { name: s.name });
    this.bus.emit("style.removed", { id }, audience);
  }

  share(viewer: Viewer, id: string, grants: Grant[]) {
    const before = this.audience(id);
    this.access!.setGrants(viewer, "style", id, grants);
    const after = this.audience(id);
    // People who just lost access drop it; people who gained it see it appear.
    const gone = Array.isArray(before) ? before.filter((m) => after !== "*" && !after.includes(m)) : [];
    if (gone.length) this.bus.emit("style.removed", { id }, gone);
    this.bus.emit("style", this.get(id), after);
    return this.get(id);
  }

  /**
   * A style the editing brain studied inside a chat, with the videos it came from recorded, so
   * sharing one of them again finds this style. The person gave the reference and watched the cut
   * made from it, so there is no draft to approve.
   */
  create(ownerId: string, name: string, card: Record<string, unknown>, hashes: string[]) {
    const id = randomUUID();
    const now = Date.now();
    this.db.tx(() => {
      this.db.run("INSERT INTO styles (id, name, status, card, source_hash, created_at, updated_at, owner_id) VALUES (?, ?, 'approved', ?, ?, ?, ?, ?)", id, name, JSON.stringify({ name, ...card }), hashes[0] ?? null, now, now, ownerId);
      for (const h of hashes) this.db.run("INSERT OR IGNORE INTO style_sources (style_id, hash) VALUES (?, ?)", id, h);
    });
    const keep = join(DIRS.styles, id);
    mkdirSync(keep, { recursive: true });
    const emit = () => {
      try {
        this.bus.emit("style", this.get(id), [ownerId]);
      } catch {
        // Deleted before its picture was ready. There is nothing left to announce.
      }
    };
    // A picture for the Styles board, from early in the first video. The style is saved either way.
    let cover: Promise<unknown> = Promise.resolve();
    try {
      const file = hashes[0] ? this.files.get(hashes[0]) : null;
      if (file?.kind === "video") cover = probe(file.path).then((m) => frameAt(file.path, Math.min(1, m.duration / 3), join(keep, "thumbnail.jpg"), 720));
    } catch {
      // The source file is gone. The style shows its colours instead.
    }
    void cover.catch(() => {}).then(emit);
    return id;
  }

  /** Prompt recipes are private to the person who wrote them. */
  recipes(ownerId: string) {
    return this.db.all<{ id: string; title: string; text: string; uses: number }>("SELECT id, title, text, uses FROM recipes WHERE owner_id = ? ORDER BY uses DESC, created_at", ownerId);
  }

  addRecipe(ownerId: string, title: string, text: string) {
    const t = title?.trim().slice(0, 120);
    const body = text?.trim().slice(0, 8000);
    if (!t || !body) throw new HttpError(400, "A recipe needs a title and some text.");
    const id = randomUUID();
    this.db.run("INSERT INTO recipes (id, title, text, created_at, owner_id) VALUES (?, ?, ?, ?, ?)", id, t, body, Date.now(), ownerId);
    this.bus.emit("recipe", { id, title: t, text: body, uses: 0 }, [ownerId]);
    return id;
  }

  useRecipe(ownerId: string, id: string) {
    this.db.run("UPDATE recipes SET uses = uses + 1 WHERE id = ? AND owner_id = ?", id, ownerId);
  }

  removeRecipe(viewer: Viewer, id: string, asAdmin = false) {
    const r = this.db.get<{ owner_id: string | null; title: string }>("SELECT owner_id, title FROM recipes WHERE id = ?", id);
    if (!r || (r.owner_id !== viewer.id && !(asAdmin && (viewer.role === "owner" || viewer.role === "admin")))) throw new HttpError(404, "That recipe doesn't exist.");
    this.db.run("DELETE FROM recipes WHERE id = ?", id);
    if (r.owner_id !== viewer.id) this.access!.audit(viewer, "recipe.remove", id, r.owner_id, { title: r.title });
  }
}
