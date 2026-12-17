import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureHome, type LearnerDatabase, openDatabase, refreshCatalog } from "../../src/index.js";

export const HASH_A = `sha256:${"a".repeat(64)}`;
export const HASH_B = `sha256:${"b".repeat(64)}`;
export const DAY = 86_400_000;
/** 2026-12-16 12:00 local-independent: tests pin `day_starts_at_hour` to 0 and use UTC. */
export const NOON = Date.UTC(2026, 11, 16, 12);

/** A learner database with one paper rig indexed, and a clock the test moves by hand. */
export async function paperDatabase(name = "aws-mini") {
  const folder = await mkdtemp(join(tmpdir(), "learn-rig-progress-"));
  const ctx = await ensureHome({ homedir: folder, env: {} });
  const db: LearnerDatabase = openDatabase(ctx);
  await cp(
    new URL(`../../../../fixtures/rigs/${name}/`, import.meta.url),
    join(ctx.library.path, "paper"),
    { recursive: true },
  );
  const result = await refreshCatalog({ db, ctx, clock: () => 1 });
  const rigUuid = result.rigs[0]?.uuid;
  if (!rigUuid) throw new Error("fixture rig was not indexed");
  db.sqlite.prepare("UPDATE learner_setting SET day_starts_at_hour = 0 WHERE id = 1").run();
  const time = { now: NOON };
  return {
    db,
    ctx,
    rigUuid,
    loaded: result.loaded,
    time,
    clock: () => time.now,
    layerHash(nodeId: string, level: number): string {
      return db.sqlite
        .prepare(
          "SELECT content_hash FROM idx_layer WHERE rig_uuid = ? AND node_id = ? AND level = ?",
        )
        .pluck()
        .get(rigUuid, nodeId, level) as string;
    },
    async close() {
      db.close();
      await rm(folder, { recursive: true, force: true });
    },
  };
}

export type PaperDatabase = Awaited<ReturnType<typeof paperDatabase>>;
