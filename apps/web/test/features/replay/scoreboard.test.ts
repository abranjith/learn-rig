import { describe, expect, it } from "vitest";
import { beatsBest, scoreboard } from "../../../src/features/replay/scoreboard.js";

const score = (correct: number, total: number) => ({ correct, total, at: 1 });
const values = (tiles: ReturnType<typeof scoreboard>) => tiles.map(({ value }) => value);

describe("scoreboard", () => {
  it("labels the three tiles in order and reads None yet without scores", () => {
    const tiles = scoreboard({ best: null, previous: null });
    expect(tiles.map(({ id, label }) => [id, label])).toEqual([
      ["best", "Your best"],
      ["last", "Last time"],
      ["round", "This round"],
    ]);
    expect(values(tiles)).toEqual(["None yet", "None yet", "None yet"]);
  });

  it("counts the round against answered questions until it finishes", () => {
    const round = { correct: 1, answered: 2, total: 5 };
    expect(values(scoreboard({ best: score(4, 5), previous: score(3, 5), round }))).toEqual([
      "4 of 5",
      "3 of 5",
      "1 of 2",
    ]);
    const fresh = { correct: 0, answered: 0, total: 5 };
    expect(scoreboard({ best: null, previous: null, round: fresh })[2]?.value).toBe("None yet");
    const done = { correct: 3, answered: 5, total: 5 };
    expect(scoreboard({ best: score(4, 5), previous: null, round: done })[2]?.value).toBe("3 of 5");
  });

  it.each([
    ["beats the best", { correct: 5, answered: 5, total: 5 }, score(4, 5), true],
    ["matches the best", { correct: 4, answered: 5, total: 5 }, score(4, 5), false],
    ["falls short", { correct: 2, answered: 5, total: 5 }, score(4, 5), false],
    ["is still running", { correct: 4, answered: 4, total: 5 }, score(1, 5), false],
    ["is the first round", { correct: 5, answered: 5, total: 5 }, null, false],
    ["beats a best of another size", { correct: 3, answered: 4, total: 4 }, score(2, 3), true],
    ["has no questions", { correct: 0, answered: 0, total: 0 }, score(0, 1), false],
  ] as const)("marks a new best only when the finished round %s", (_, round, best, expected) => {
    expect(beatsBest(round, best)).toBe(expected);
    const tile = scoreboard({ best, previous: null, round })[2];
    expect(tile?.emphasis === "new-best").toBe(expected);
  });
});
