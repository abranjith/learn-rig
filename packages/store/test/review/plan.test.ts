import { expect, it } from "vitest";
import { estimateMinutes, interleave, planRun } from "../../src/review/plan.js";

const cards = (rigUuid: string, n: number, kind = "choice") =>
  Array.from({ length: n }, (_, i) => ({ rigUuid, nodeId: rigUuid, kind, i }));
it("budgets a prefix and respects overrides and caps", () => {
  const a = cards("a", 60),
    b = cards("b", 40, "flashcard");
  expect(planRun(a)).toEqual(a.slice(0, 20));
  expect(planRun(b)).toHaveLength(30);
  expect(planRun([...a.slice(0, 19), ...b])).toHaveLength(20);
  expect(estimateMinutes(planRun(b))).toBe(10);
  expect(estimateMinutes([])).toBe(0);
  expect(planRun(a, { limit: 55 })).toHaveLength(50);
  expect(planRun([...a, ...b], { limit: 5 })).toEqual(a.slice(0, 5));
  expect(
    planRun(a, { rules: { runTargetMinutes: 0, cardSeconds: { choice: 30, flashcard: 20 } } }),
  ).toHaveLength(1);
});
it("rotates without mutating queues and avoids repeats", () => {
  const a = cards("a", 3),
    b = cards("b", 1),
    c = cards("c", 2);
  expect(interleave([...a, ...b])).toEqual([a[0], b[0], a[1], a[2]]);
  expect(
    interleave([...a, ...b, ...c])
      .map((x) => x.rigUuid)
      .join(""),
  ).toBe("abcaca");
  const other = { rigUuid: "a", kind: "choice", i: 3, nodeId: "other" };
  expect(interleave([...a, other])).toEqual([a[0], other, a[1], a[2]]);
});
