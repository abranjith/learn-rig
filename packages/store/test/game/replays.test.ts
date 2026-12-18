import { expect, it } from "vitest";
import {
  compareAttempt,
  type LedgerEvent,
  lastTimeFor,
  NO_ALIASES,
  personalBest,
  replayAttempts,
} from "../../src/index.js";
import { ev, RIG, RUN, RUN_2 } from "../support/events.js";

it("compares complete attempts by accuracy and preserves the earliest tie", () => {
  const answer = (runId: string, position: number): LedgerEvent => ({
    ...ev.answer("node", `q-${position}`, true),
    runId,
    type: "question_answered",
    data: { correct: position === 1, choice: ["a"], position, of: 2, context: "replay" },
  });
  const attempts = replayAttempts([answer(RUN, 1), answer(RUN_2, 1), answer(RUN, 2)], NO_ALIASES, {
    rigUuid: RIG,
    nodeId: "node",
    level: 0,
  });
  expect(attempts).toHaveLength(1);
  const first = attempts[0];
  if (!first) throw new Error("missing attempt");
  expect(lastTimeFor(first, "q-1")).toBe("correct");
  expect(lastTimeFor(first, "q-2")).toBe("incorrect");
  expect(lastTimeFor(first, "q-3")).toBeNull();
  expect(compareAttempt(first.score, null)).toBe("first");
  const tie = { ...first, score: { correct: 2, total: 4, at: 2 } };
  expect(personalBest([first, tie])).toBe(first.score);
  expect(
    [1, 2, 3].map((correct) => compareAttempt({ ...tie.score, correct }, first.score)),
  ).toEqual(["below", "matched", "new_best"]);
});
