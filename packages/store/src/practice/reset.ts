import type { Clock, LearnerDatabase } from "../db/open.js";
import { appendProgressEvent } from "../ledger/append.js";
import type { Aliases } from "../progress/aliases.js";
import { layerPracticeState } from "./layer-state.js";

/**
 * Makes a layer's questions answerable again, as practice. Nothing is recorded when no question
 * was answered since the last reset. Review items are untouched.
 */
export function resetLayerQuestions(
  database: LearnerDatabase,
  aliases: Aliases,
  input: { rigUuid: string; nodeId: string; level: number },
  clock: Clock,
): { reset: boolean } {
  return database.sqlite
    .transaction(() => {
      if (layerPracticeState(database, aliases, input).answers.size === 0) return { reset: false };
      const { rigUuid, nodeId, level } = input;
      appendProgressEvent(
        database,
        { type: "layer_questions_reset", rigUuid, nodeId, level },
        clock,
      );
      return { reset: true };
    })
    .immediate();
}
