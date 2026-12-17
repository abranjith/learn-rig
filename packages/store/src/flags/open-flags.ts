import type { LearnerDatabase } from "../db/open.js";
import type { Aliases } from "../progress/aliases.js";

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

/**
 * Canonical ids of the questions with an open report: not dismissed, and the report's hash still
 * equals the current layer hash (questions) or overlay entry hash (bridge questions). Such
 * questions are neither drawn nor reviewed.
 */
export function flaggedItemIds(
  { sqlite }: LearnerDatabase,
  aliases: Aliases,
  rigUuid: string,
): Set<string> {
  const rows = sqlite
    .prepare<[string], { itemId: string }>(`
    SELECT flag.item_id AS itemId
    FROM progress_event flag
    LEFT JOIN idx_id_alias alias ON alias.rig_uuid = flag.rig_uuid AND alias.entity = 'node'
      AND alias.alias_id = flag.node_id
    WHERE flag.rig_uuid = ? AND flag.type = 'content_flagged' AND flag.item_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM progress_event dismissal
        WHERE dismissal.ref_event_id = flag.id AND dismissal.type = 'flag_dismissed'
      )
      AND (
        (flag.bridge_id IS NULL AND EXISTS (
          SELECT 1 FROM idx_layer layer WHERE layer.rig_uuid = flag.rig_uuid
            AND layer.node_id = COALESCE(alias.canonical_id, flag.node_id)
            AND layer.level = flag.level AND layer.content_hash = flag.content_hash))
        OR (flag.bridge_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM idx_bridge_entry entry WHERE entry.rig_uuid = flag.rig_uuid
            AND entry.node_id = COALESCE(alias.canonical_id, flag.node_id)
            AND entry.bridge_id = flag.bridge_id AND entry.content_hash = flag.content_hash))
      )
  `)
    .all(rigUuid);
  return new Set(rows.map(({ itemId }) => aliases.item(rigUuid, itemId)));
}
