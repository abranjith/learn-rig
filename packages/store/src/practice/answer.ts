import type { Clock, LearnerDatabase } from "../db/open.js";
import { appendProgressEvent } from "../ledger/append.js";
import type { Aliases } from "../progress/aliases.js";
import { PROGRESS_RULES } from "../progress/rules.js";
import { newCardFields } from "../review/fsrs.js";
import { findReviewState, saveReviewState } from "../review/state.js";
import { layerPracticeState } from "./layer-state.js";

export interface AnswerInput {
  rigUuid: string;
  /** Canonical ids. */
  nodeId: string;
  itemId: string;
  level: number;
  bridgeId: string | null;
  /** The layer's hash, or the overlay entry's for a bridge question. */
  contentHash: string;
  kind: string;
  choice: readonly string[];
  correct: boolean;
  replay?: { runId: string; of: number };
}

export type AnswerOutcome =
  | "already_answered"
  | {
      eventId: number;
      position?: number;
      xpAwarded: number;
      /** The question already had a correct answer, so this one earns no XP. */
      practice: boolean;
      reviewItem: "created" | "exists";
    };

/**
 * Records a follow-up or replay answer in one transaction. The earliest correct answer to a question earns
 * XP. The first answer, right or wrong, makes the question a review item: a new FSRS card due now
 * (FEAT-010 D1, D3).
 */
export function recordAnswer(
  database: LearnerDatabase,
  aliases: Aliases,
  input: AnswerInput,
  clock: Clock,
): AnswerOutcome {
  const { sqlite } = database;
  return sqlite
    .transaction((): AnswerOutcome => {
      const replay = input.replay;
      let position: number | undefined;
      if (replay) {
        const rows = sqlite
          .prepare<[string], { itemId: string }>(
            "SELECT item_id AS itemId FROM progress_event WHERE run_id=? AND type='question_answered'",
          )
          .all(replay.runId);
        if (
          rows.length >= replay.of ||
          rows.some((row) => aliases.item(input.rigUuid, row.itemId) === input.itemId)
        )
          return "already_answered";
        position = rows.length + 1;
      } else if (layerPracticeState(database, aliases, input).answers.has(input.itemId))
        return "already_answered";
      const hadCorrect = sqlite
        .prepare<[string], { itemId: string }>(`
        SELECT item_id AS itemId FROM progress_event
        WHERE rig_uuid = ? AND type = 'question_answered' AND item_id IS NOT NULL
          AND json_extract(data, '$.correct') = 1
      `)
        .all(input.rigUuid)
        .some(({ itemId }) => aliases.item(input.rigUuid, itemId) === input.itemId);
      const at = clock();
      const eventId = appendProgressEvent(
        database,
        {
          type: "question_answered",
          rigUuid: input.rigUuid,
          nodeId: input.nodeId,
          level: input.level,
          itemId: input.itemId,
          bridgeId: input.bridgeId,
          contentHash: input.contentHash,
          ...(replay ? { runId: replay.runId } : {}),
          data: {
            correct: input.correct,
            choice: [...input.choice],
            ...(replay ? { context: "replay", position, of: replay.of } : { context: "follow_up" }),
          },
        },
        () => at,
      );
      const existing = findReviewState(database, aliases, input.rigUuid, input.itemId);
      if (!existing) {
        saveReviewState(
          database,
          {
            rigUuid: input.rigUuid,
            itemId: input.itemId,
            nodeId: input.nodeId,
            level: input.level,
            itemKind: input.kind,
            sourceEventId: eventId,
            ...newCardFields(at),
          },
          at,
          false,
        );
      }
      return {
        eventId,
        ...(position ? { position } : {}),
        xpAwarded: input.correct && !hadCorrect ? PROGRESS_RULES.followUpXp : 0,
        practice: hadCorrect,
        reviewItem: existing ? "exists" : "created",
      };
    })
    .immediate();
}
