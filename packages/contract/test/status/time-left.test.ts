import { expect, it } from "vitest";
import { timeLeft } from "../../src/index.js";

const MINUTE = 60_000;
/** Ends of lessons with these gaps in minutes. */
const ends = (...gaps: number[]) => {
  let at = 0;
  return gaps.map((gap) => {
    at += gap * MINUTE;
    return at;
  });
};
const steady = (count: number, gap = 2) => ends(...Array<number>(count).fill(gap));

it("needs ten finished lessons and something left", () => {
  expect(timeLeft({ finishedAt: steady(9), remaining: 10 })).toBeUndefined();
  expect(timeLeft({ finishedAt: steady(10), remaining: 0 })).toBeUndefined();
  expect(timeLeft({ finishedAt: steady(10), remaining: 10 })).toEqual({
    unit: "minutes",
    min: 15,
    max: 25,
  });
});

it("widens the range when the recent pace is slower", () => {
  const finishedAt = ends(...Array<number>(10).fill(1), ...Array<number>(10).fill(3));
  expect(timeLeft({ finishedAt, remaining: 10 })).toEqual({ unit: "minutes", min: 15, max: 40 });
});

it("counts a night's sleep as half an hour at most", () => {
  const finishedAt = ends(...Array<number>(9).fill(2), 8 * 60);
  // (18 + 30) / 10 = 4.8 minutes each.
  expect(timeLeft({ finishedAt, remaining: 10 })).toEqual({ unit: "minutes", min: 40, max: 60 });
});

it.each([
  [35, { unit: "minutes", min: 55, max: 90 }],
  [36, { unit: "hours", min: 1, max: 2 }],
  [600, { unit: "hours", min: 16, max: 25 }],
  [1, { unit: "minutes", min: 0, max: 5 }],
])("picks a unit for %i lessons of two minutes", (remaining, expected) => {
  expect(timeLeft({ finishedAt: steady(12), remaining })).toEqual(expected);
});
