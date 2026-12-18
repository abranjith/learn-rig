import { expect, it } from "vitest";
import { walkStreak } from "../../src/progress/streak.js";

const day = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString().slice(0, 10);
const days = (n: number) => new Set(Array.from({ length: n }, (_, i) => day(i + 1)));
it.each([
  [0, 0],
  [6, 0],
  [7, 1],
  [14, 2],
  [21, 2],
] as const)("caps freezes after %i days", (n, held) => {
  expect(walkStreak(days(n), new Set(), day(n + 1))).toMatchObject({ days: n, freezes: { held } });
});
it("covers all or none, even on the first activity today", () => {
  expect(walkStreak(days(7), new Set(), day(9))).toMatchObject({
    days: 7,
    pending: [day(8)],
    freezes: { held: 0 },
    atRisk: true,
  });
  expect(walkStreak(days(7), new Set(), day(10))).toMatchObject({
    days: 0,
    pending: [],
    freezes: { held: 1 },
  });
  expect(walkStreak(days(14), new Set(), day(17))).toMatchObject({
    days: 14,
    pending: [day(15), day(16)],
    covered: [day(16), day(15)],
  });
  const active = days(7).add(day(9));
  expect(walkStreak(active, new Set([day(8)]), day(10))).toMatchObject({
    days: 8,
    best: 8,
    freezes: { held: 0 },
  });
  expect(walkStreak(active, new Set(), day(10))).toMatchObject({
    days: 1,
    best: 7,
    freezes: { held: 1 },
  });
  expect(walkStreak(days(6).add(day(8)), new Set([day(7)]), day(9)).freezes.held).toBe(1);
});
