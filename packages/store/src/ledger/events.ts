import { z } from "zod";
import type { progressEventTypeValues } from "../db/enums.js";
import type { LearnerDatabase } from "../db/open.js";
import {
  answerDataSchema,
  freezeDataSchema,
  questDataSchema,
  ratingDataSchema,
  runStartedDataSchema,
  scenarioGradedDataSchema,
} from "./append.js";

interface EventBase {
  id: number;
  occurredAt: number;
  localDay: string;
  rigUuid: string | null;
  nodeId: string | null;
  level: number | null;
  itemId: string | null;
  bridgeId: string | null;
  blockId: string | null;
  contentHash: string | null;
  runId: string | null;
  refEventId: number | null;
}

type Empty = Record<string, never>;
type Typed =
  | { type: "quest_completed"; data: z.infer<typeof questDataSchema> }
  | { type: "streak_freeze_used"; data: z.infer<typeof freezeDataSchema> }
  | { type: "layer_read"; data: Empty }
  | { type: "question_answered"; data: z.infer<typeof answerDataSchema> }
  | { type: "layer_questions_reset"; data: Empty }
  | { type: "review_run_started"; data: z.infer<typeof runStartedDataSchema> }
  | { type: "review_rated"; data: z.infer<typeof ratingDataSchema> }
  | { type: "review_run_finished"; data: Empty }
  | { type: "scenario_graded"; data: z.infer<typeof scenarioGradedDataSchema> }
  | {
      type: Exclude<
        (typeof progressEventTypeValues)[number],
        | "streak_freeze_used"
        | "quest_completed"
        | "layer_read"
        | "question_answered"
        | "layer_questions_reset"
        | "review_run_started"
        | "review_rated"
        | "review_run_finished"
        | "scenario_graded"
      >;
      data: Record<string, unknown>;
    };

/** One ledger row with its `data` checked against the shape of its type and version. */
export type LedgerEvent = EventBase & Typed;

const emptyData = z.object({}).transform(() => ({}) as Empty);
const dataSchemas: Partial<Record<string, z.ZodType>> = {
  streak_freeze_used: freezeDataSchema,
  quest_completed: questDataSchema,
  layer_read: emptyData,
  question_answered: answerDataSchema,
  layer_questions_reset: emptyData,
  review_run_started: runStartedDataSchema,
  review_rated: ratingDataSchema,
  review_run_finished: emptyData,
  scenario_graded: scenarioGradedDataSchema,
};
const genericData = z.record(z.string(), z.unknown());

type Row = EventBase & { type: string; dataVersion: number; data: string };

/**
 * Reads the ledger in event order. A row whose `data` does not fit its type is skipped and
 * counted, never thrown: derivations must survive one bad row.
 */
export function readProgressEvents(
  { sqlite }: LearnerDatabase,
  { rigUuid, after = 0 }: { rigUuid?: string; after?: number } = {},
): { events: LedgerEvent[]; skipped: number } {
  const rows = sqlite
    .prepare<unknown[], Row>(`
    SELECT id, type, occurred_at AS occurredAt, local_day AS localDay, rig_uuid AS rigUuid,
      node_id AS nodeId, level, item_id AS itemId, bridge_id AS bridgeId, block_id AS blockId,
      content_hash AS contentHash, run_id AS runId, ref_event_id AS refEventId,
      data_version AS dataVersion, data
    FROM progress_event WHERE id > ? ${rigUuid === undefined ? "" : "AND rig_uuid = ?"}
    ORDER BY id
  `)
    .all(after, ...(rigUuid === undefined ? [] : [rigUuid]));
  const events: LedgerEvent[] = [];
  let skipped = 0;
  for (const { dataVersion, data, ...row } of rows) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      skipped++;
      continue;
    }
    const schema = dataSchemas[row.type] ?? genericData;
    const result = dataVersion === 1 ? schema.safeParse(parsed) : undefined;
    if (
      !result?.success ||
      (row.type === "question_answered" &&
        ((result.data as z.infer<typeof answerDataSchema>).context === "replay") !==
          (row.runId !== null))
    ) {
      skipped++;
      continue;
    }
    events.push({ ...row, data: result.data } as LedgerEvent);
  }
  return { events, skipped };
}
