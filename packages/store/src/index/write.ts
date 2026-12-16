import { eq } from "drizzle-orm";
import type { LearnerDatabase } from "../db/open.js";
import {
  idxBridge,
  idxBridgeEntry,
  idxIdAlias,
  idxLayer,
  idxNode,
  idxPracticeItem,
  idxPrerequisite,
  idxTrack,
  rig,
} from "../db/schema.js";
import type { IndexRows } from "./build.js";

function clearRows({ db, sqlite }: LearnerDatabase, uuid: string): void {
  sqlite.prepare("DELETE FROM idx_search WHERE rig_uuid = ?").run(uuid);
  db.delete(idxTrack).where(eq(idxTrack.rigUuid, uuid)).run();
  db.delete(idxBridge).where(eq(idxBridge.rigUuid, uuid)).run();
  db.delete(idxIdAlias).where(eq(idxIdAlias.rigUuid, uuid)).run();
}

export function clearRigIndex(database: LearnerDatabase, uuid: string): void {
  database.sqlite.transaction(() => clearRows(database, uuid))();
}

export function writeRigIndex(
  database: LearnerDatabase,
  uuid: string,
  rows: IndexRows,
  now: number,
): void {
  const { db, sqlite } = database;
  sqlite.transaction(() => {
    clearRows(database, uuid);
    for (const row of rows.tracks) db.insert(idxTrack).values(row).run();
    for (const row of rows.bridges) db.insert(idxBridge).values(row).run();
    for (const row of rows.nodes) db.insert(idxNode).values(row).run();
    for (const row of rows.aliases) db.insert(idxIdAlias).values(row).run();
    for (const row of rows.prerequisites) db.insert(idxPrerequisite).values(row).run();
    for (const row of rows.layers) db.insert(idxLayer).values(row).run();
    for (const row of rows.overlays) db.insert(idxBridgeEntry).values(row).run();
    for (const row of rows.practice) db.insert(idxPracticeItem).values(row).run();
    const insert = sqlite.prepare(`INSERT INTO idx_search
      (rig_uuid, doc_type, node_id, level, bridge_id, title, body, aliases)
      VALUES (@rigUuid, @docType, @nodeId, @level, @bridgeId, @title, @body, @aliases)`);
    for (const row of rows.search) insert.run(row);
    db.update(rig)
      .set({ indexedAt: new Date(now) })
      .where(eq(rig.uuid, uuid))
      .run();
  })();
}
