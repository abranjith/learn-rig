import { type Flag, type FlagRequest, flagRequestSchema } from "@learn-rig/contract";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { appendProgressEvent, flagTargetColumns } from "../ledger/append.js";

type RecordFlagInput = FlagRequest & { rigUuid: string };

/** A repeated report for the same version, target and reason returns the original event. */
export function recordFlag(
  database: LearnerDatabase,
  { rigUuid, ...request }: RecordFlagInput,
  clock: Clock,
): { flag: Flag; created: boolean } {
  const { nodeId, target, contentHash, reason, note } = flagRequestSchema.parse(request);
  return database.sqlite
    .transaction(() => {
      const existing = database.sqlite
        .prepare<
          {
            rigUuid: string;
            nodeId: string;
            contentHash: string;
            reason: string;
          } & ReturnType<typeof flagTargetColumns>,
          { id: number; note: string | null; createdAt: number }
        >(`
      SELECT flag.id, json_extract(flag.data, '$.note') AS note, flag.occurred_at AS createdAt
      FROM progress_event flag
      LEFT JOIN idx_id_alias alias ON alias.rig_uuid = flag.rig_uuid
        AND alias.entity = 'node' AND alias.alias_id = flag.node_id
      WHERE flag.rig_uuid = @rigUuid AND flag.type = 'content_flagged'
        AND COALESCE(alias.canonical_id, flag.node_id) = @nodeId AND flag.content_hash = @contentHash
        AND flag.level IS @level AND flag.bridge_id IS @bridgeId
        AND flag.block_id IS @blockId AND flag.item_id IS @itemId
        AND json_extract(flag.data, '$.reason') = @reason
        AND NOT EXISTS (
          SELECT 1 FROM progress_event dismissal
          WHERE dismissal.ref_event_id = flag.id AND dismissal.type = 'flag_dismissed'
        )
      ORDER BY flag.id LIMIT 1
    `)
        .get({ rigUuid, nodeId, contentHash, reason, ...flagTargetColumns(target) });
      if (existing) return { flag: { ...existing, nodeId, target, reason }, created: false };
      const createdAt = clock();
      const id = appendProgressEvent(
        database,
        {
          type: "content_flagged",
          rigUuid,
          nodeId,
          target,
          contentHash,
          data: { reason, ...(note ? { note } : {}) },
        },
        () => createdAt,
      );
      return { flag: { id, nodeId, target, reason, note: note || null, createdAt }, created: true };
    })
    .immediate();
}

export function dismissFlag(
  database: LearnerDatabase,
  rigUuid: string,
  id: number,
  clock: Clock,
): "not_found" | "already_dismissed" | { dismissed: true } {
  const { sqlite } = database;
  return sqlite
    .transaction(() => {
      const flag = sqlite
        .prepare<[string, number], { dismissed: number }>(`
      SELECT EXISTS (
        SELECT 1 FROM progress_event dismissal
        WHERE dismissal.ref_event_id = flag.id AND dismissal.type = 'flag_dismissed'
      ) AS dismissed
      FROM progress_event flag
      WHERE flag.rig_uuid = ? AND flag.id = ? AND flag.type = 'content_flagged'
    `)
        .get(rigUuid, id);
      if (!flag) return "not_found";
      if (flag.dismissed) return "already_dismissed";
      appendProgressEvent(database, { type: "flag_dismissed", rigUuid, refEventId: id }, clock);
      return { dismissed: true } as const;
    })
    .immediate();
}
