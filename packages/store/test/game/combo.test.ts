import { expect, it } from "vitest";
import { comboFor, runCombos } from "../../src/game/combo.js";

it.each([
  [0, 1],
  [2, 1],
  [3, 2],
  [6, 3],
  [12, 3],
] as const)("steps after %i recalls", (n, combo) => {
  expect(comboFor(Array(n).fill(2), 3)).toEqual({ combo, hits: n + 1 });
});
it("resets on Again and keeps the best", () => {
  const run = runCombos([2, 3, 4, 3, 1, 3]);
  expect(run).toMatchObject({ bestCombo: 2, longestHits: 4 });
  expect(run.combos.slice(-2)).toEqual([
    { combo: 1, hits: 0 },
    { combo: 1, hits: 1 },
  ]);
});
