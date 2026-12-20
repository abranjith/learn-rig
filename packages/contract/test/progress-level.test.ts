import { expect, it } from "vitest";
import { levelFor, levelStartXp } from "../src/index.js";

it("preserves the XP curve", () => {
  expect(Array.from({ length: 9 }, (_, i) => levelStartXp(i + 1))).toEqual([
    0, 100, 300, 600, 1000, 1500, 2100, 2800, 3600,
  ]);
  expect(
    [-1, 0, 99, 99.9, 100, 299, 300, 3599, 3600, levelStartXp(100000)].map(
      (x) => levelFor(x).level,
    ),
  ).toEqual([1, 1, 1, 1, 2, 2, 3, 8, 9, 100000]);
  expect(levelFor(20, 10).level).toBe(2);
});
