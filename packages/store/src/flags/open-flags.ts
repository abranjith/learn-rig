import type { LearnerDatabase } from "../db/open.js";

export interface OpenFlag {
  id: number;
  nodeId: string;
  level: number | null;
  bridgeId: string | null;
  blockId: string | null;
  itemId: string | null;
  contentHash: string;
  reason: string | null;
  note: string | null;
  occurredAt: number;
}

/** Reads flags without a dismissal. The caller checks them against the current files. */
export function openFlags({ sqlite }: LearnerDatabase, rigUuid: string): OpenFlag[] {
  return sqlite
    .prepare<[string], OpenFlag>(`
    SELECT flag.id, flag.node_id AS nodeId, flag.level, flag.bridge_id AS bridgeId, flag.block_id AS blockId,
      flag.item_id AS itemId, flag.content_hash AS contentHash, flag.occurred_at AS occurredAt,
      json_extract(flag.data, '$.reason') AS reason, json_extract(flag.data, '$.note') AS note
    FROM progress_event flag
    WHERE flag.rig_uuid = ? AND flag.type = 'content_flagged'
      AND flag.node_id IS NOT NULL AND flag.content_hash IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM progress_event dismissal
        WHERE dismissal.ref_event_id = flag.id AND dismissal.type = 'flag_dismissed'
      )
    ORDER BY flag.id
  `)
    .all(rigUuid);
}
