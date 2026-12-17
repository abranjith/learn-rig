import { describe, expect, it } from "vitest";
import { drawQuestions } from "../../src/index.js";

const pool = ["a", "b", "c", "d"].map((itemId) => ({ itemId }));
const draw = (overrides: Partial<Parameters<typeof drawQuestions>[0]> = {}) =>
  drawQuestions({
    pool,
    answered: new Map(),
    flagged: new Set(),
    count: 2,
    seed: "seed-0",
    ...overrides,
  });

describe("drawQuestions", () => {
  it("returns unanswered questions first, in a stable seeded order", () => {
    const first = draw();
    expect(first.items).toHaveLength(2);
    expect(first.items.every(({ status }) => status === "unanswered")).toBe(true);
    expect(draw().items).toEqual(first.items);
    expect(first).toMatchObject({
      poolSize: 4,
      unansweredCount: 4,
      answeredCount: 0,
      flaggedCount: 0,
    });
  });

  it("reorders with another seed, such as after a reset", () => {
    const orders = new Set(
      Array.from({ length: 8 }, (_, reset) =>
        draw({ seed: `seed-${reset}`, count: 4 })
          .items.map(({ item }) => item.itemId)
          .join(),
      ),
    );
    expect(orders.size).toBeGreaterThan(1);
  });

  it("keeps the order of existing items when a question is added", () => {
    const before = draw({ count: 4 }).items.map(({ item }) => item.itemId);
    const after = draw({ pool: [...pool, { itemId: "e" }], count: 5 })
      .items.map(({ item }) => item.itemId)
      .filter((id) => id !== "e");
    expect(after).toEqual(before);
  });

  it("fills with answered questions, most recent first, when few are unanswered", () => {
    const result = draw({
      answered: new Map([
        ["a", 5],
        ["b", 9],
        ["c", 7],
      ]),
      count: 3,
    });
    expect(result.items.map(({ item, status }) => [item.itemId, status])).toEqual([
      ["d", "unanswered"],
      ["b", "answered"],
      ["c", "answered"],
    ]);
    expect(result).toMatchObject({ unansweredCount: 1, answeredCount: 3 });
  });

  it("leaves unanswered flagged questions out, and shows answered ones as flagged", () => {
    const result = draw({
      answered: new Map([["a", 1]]),
      flagged: new Set(["a", "b"]),
      count: 4,
    });
    expect(result.items.map(({ item, status }) => [item.itemId, status])).toEqual(
      expect.arrayContaining([
        ["a", "flagged"],
        ["c", "unanswered"],
        ["d", "unanswered"],
      ]),
    );
    expect(result.items.some(({ item }) => item.itemId === "b")).toBe(false);
    expect(result).toMatchObject({ flaggedCount: 2, unansweredCount: 2, answeredCount: 1 });
  });

  it("handles a pool of one, an empty pool and a zero count", () => {
    expect(draw({ pool: [{ itemId: "x" }] }).items).toHaveLength(1);
    expect(draw({ pool: [] })).toEqual({
      items: [],
      poolSize: 0,
      unansweredCount: 0,
      answeredCount: 0,
      flaggedCount: 0,
    });
    expect(draw({ count: 0 }).items).toEqual([]);
  });
});
