import type { LearnerDatabase } from "../db/open.js";
import type { Aliases } from "../progress/aliases.js";
import type { FsrsFields } from "./fsrs.js";

export interface ReviewStateRow extends FsrsFields {
  rigUuid: string;
  itemId: string;
  nodeId: string;
  level: number | null;
  itemKind: string;
  sourceEventId: number;
  createdAt: number;
  updatedAt: number;
}

const COLUMNS = `rig_uuid AS rigUuid, item_id AS itemId, node_id AS nodeId, level,
  item_kind AS itemKind, fsrs_state AS fsrsState, due_at AS dueAt, stability, difficulty,
  elapsed_days AS elapsedDays, scheduled_days AS scheduledDays, learning_steps AS learningSteps,
  reps, lapses, last_review_at AS lastReviewAt, source_event_id AS sourceEventId,
  created_at AS createdAt, updated_at AS updatedAt`;

export function reviewStates({ sqlite }: LearnerDatabase, rigUuid?: string): ReviewStateRow[] {
  return sqlite
    .prepare<unknown[], ReviewStateRow>(
      `SELECT ${COLUMNS} FROM review_item_state ${rigUuid === undefined ? "" : "WHERE rig_uuid = ?"} ORDER BY rig_uuid, item_id`,
    )
    .all(...(rigUuid === undefined ? [] : [rigUuid]));
}

/** The review row of an item, stored under its current id or one of its former ids. */
export function findReviewState(
  database: LearnerDatabase,
  aliases: Aliases,
  rigUuid: string,
  canonicalItemId: string,
): ReviewStateRow | undefined {
  return reviewStates(database, rigUuid).find(
    ({ itemId }) => aliases.item(rigUuid, itemId) === canonicalItemId,
  );
}

/** Insert a row, or update the FSRS fields of an existing one (keeping its stored id). */
export function saveReviewState(
  { sqlite }: LearnerDatabase,
  row: Omit<ReviewStateRow, "createdAt" | "updatedAt">,
  at: number,
  existing: boolean,
): void {
  const values = { ...row, at };
  if (existing) {
    sqlite
      .prepare(`
      UPDATE review_item_state SET fsrs_state = @fsrsState, due_at = @dueAt, stability = @stability,
        difficulty = @difficulty, elapsed_days = @elapsedDays, scheduled_days = @scheduledDays,
        learning_steps = @learningSteps, reps = @reps, lapses = @lapses,
        last_review_at = @lastReviewAt, source_event_id = @sourceEventId, updated_at = @at
      WHERE rig_uuid = @rigUuid AND item_id = @itemId
    `)
      .run(values);
    return;
  }
  sqlite
    .prepare(`
    INSERT INTO review_item_state (rig_uuid, item_id, node_id, level, item_kind, fsrs_state, due_at,
      stability, difficulty, elapsed_days, scheduled_days, learning_steps, reps, lapses,
      last_review_at, source_event_id, created_at, updated_at)
    VALUES (@rigUuid, @itemId, @nodeId, @level, @itemKind, @fsrsState, @dueAt, @stability,
      @difficulty, @elapsedDays, @scheduledDays, @learningSteps, @reps, @lapses, @lastReviewAt,
      @sourceEventId, @at, @at)
  `)
    .run(values);
}
