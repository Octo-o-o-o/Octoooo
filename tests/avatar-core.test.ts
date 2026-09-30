import Database from "better-sqlite3";
import { expect, it } from "vitest";
import { AvatarService } from "../apps/gateway/src/modules/avatar/application/service.js";
import { SqliteAvatarRepository } from "../apps/gateway/src/adapters/sqlite/avatar.js";
import type { SpriteVariant } from "../apps/gateway/src/modules/avatar/domain/pack.js";
function fixture(inspect: () => Promise<{ variants: SpriteVariant[] }>) {
  const db = new Database(":memory:");
  const repository = new SqliteAvatarRepository(db);
  db.exec("CREATE TABLE preferences (device TEXT PRIMARY KEY, avatar TEXT); INSERT INTO preferences VALUES ('device',NULL)");
  const service = new AvatarService(repository, { now: () => 1000, inspect,
    device: () => ({ active: true, parentActive: true, presentation: "full", bindingId: "binding", formFactor: "phone" }),
    preferences: () => ({ avatar_id: (db.prepare("SELECT avatar FROM preferences").get() as { avatar: string | null }).avatar, desired_avatar: 1 }),
    select: (_id, avatarId) => { db.prepare("UPDATE preferences SET avatar=?").run(avatarId); },
  });
  return { db, repository, service };
}
const variant: SpriteVariant = { tier: "phone", manifest: { schema: "sprite-v1", id: "a".repeat(32), version: 1, tier: "phone", poster: "poster.png", canvas: { w: 1, h: 1 }, assets: [{ path: "poster.png", sha256: "synthetic", w: 1, h: 1 }], states: { idle: { asset: "poster.png", fallback: "image" } }, anchors: { eyes: [0.5, 0.4], mouth: [0.5, 0.7] }, license: "synthetic-test" }, files: [{ name: "poster.png", data: Buffer.from("synthetic-not-decoded") }] };
it("rolls back preference selection and preserves the published release when grant insertion fails", async () => {
  const f = fixture(async () => ({ variants: [variant] }));
  try {
    const staged = await f.service.import(Buffer.alloc(0)); f.service.publish(staged.id);
    f.db.exec("CREATE TRIGGER reject_avatar_grant BEFORE INSERT ON presentation_avatar_grants BEGIN SELECT RAISE(ABORT,'synthetic grant failure'); END");
    expect(() => f.service.grant(staged.id, "device")).toThrow("synthetic grant failure");
    expect(f.db.prepare("SELECT avatar FROM preferences").get()).toEqual({ avatar: null });
    expect(f.repository.published(staged.id)).toEqual({ version: 1 });
    f.db.exec("DROP TRIGGER reject_avatar_grant"); f.service.grant(staged.id, "device");
    expect(f.service.file("device", staged.id, "poster.png")).toEqual(variant.files[0]!.data);
    expect(() => f.service.file("device", staged.id, "../poster.png")).toThrow("素材不存在");
  } finally { await f.service.stop(); f.db.close(); }
});
it("waits for an owned decoder and discards its result before SQLite closes", async () => {
  let finish!: (result: { variants: SpriteVariant[] }) => void;
  const f = fixture(async () => new Promise(resolve => { finish = resolve; }));
  try {
    const importing = f.service.import(Buffer.alloc(0)), stopped = f.service.stop();
    finish({ variants: [variant] }); await expect(importing).rejects.toMatchObject({ code: "unavailable" }); await stopped;
    expect(f.repository.stage(variant.manifest.id)).toBeUndefined();
  } finally { await f.service.stop(); f.db.close(); }
});
