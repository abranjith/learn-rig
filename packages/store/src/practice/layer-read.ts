import type { Clock, LearnerDatabase } from "../db/open.js";
import { appendProgressEvent, learningDay } from "../ledger/append.js";

/**
 * Records that a layer was read to the end, once per layer version and learning day, so re-reading
 * does not flood the ledger.
 */
export function recordLayerRead(
  database: LearnerDatabase,
  input: { rigUuid: string; nodeId: string; level: number; contentHash: string },
  clock: Clock,
): { recorded: boolean } {
  return database.sqlite
    .transaction(() => {
      const at = clock();
      const exists = database.sqlite
        .prepare(`
        SELECT 1 FROM progress_event WHERE rig_uuid = @rigUuid AND node_id = @nodeId
          AND level = @level AND type = 'layer_read' AND content_hash = @contentHash
          AND local_day = @day
      `)
        .get({ ...input, day: learningDay(database, at) });
      if (exists) return { recorded: false };
      const { rigUuid, nodeId, level, contentHash } = input;
      appendProgressEvent(
        database,
        { type: "layer_read", rigUuid, nodeId, level, contentHash },
        () => at,
      );
      return { recorded: true };
    })
    .immediate();
}
