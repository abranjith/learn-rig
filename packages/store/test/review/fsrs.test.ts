import { describe, expect, it } from "vitest";
import { applyRating, fromCard, newCardFields, toCard } from "../../src/index.js";

const AT = Date.UTC(2026, 11, 16, 12);
const DAY = 86_400_000;

describe("FSRS wrapper", () => {
  it("creates a new card due at its creation time", () => {
    expect(newCardFields(AT)).toMatchObject({
      fsrsState: "new",
      dueAt: AT,
      reps: 0,
      lapses: 0,
      lastReviewAt: null,
      elapsedDays: 0,
    });
  });

  it("moves a new card forward on Good and keeps it due sooner on Again", () => {
    const good = applyRating(newCardFields(AT), 3, AT);
    const again = applyRating(newCardFields(AT), 1, AT);
    expect(good.fsrsState).not.toBe("new");
    expect(good.dueAt).toBeGreaterThan(AT);
    expect(good.reps).toBe(1);
    expect(good.lastReviewAt).toBe(AT);
    expect(again.dueAt).toBeLessThanOrEqual(good.dueAt);
  });

  it("is deterministic (no fuzz)", () => {
    const run = () =>
      [3, 3, 4, 3].reduce(
        (fields, rating, index) => applyRating(fields, rating as 3 | 4, AT + index * 10 * DAY),
        newCardFields(AT),
      );
    expect(run()).toEqual(run());
  });

  it("counts lapses and elapsed days on a review card", () => {
    let fields = newCardFields(AT);
    for (const [rating, offset] of [
      [3, 0],
      [3, 1],
      [3, 5],
    ] as const)
      fields = applyRating(fields, rating, AT + offset * DAY);
    expect(fields.fsrsState).toBe("review");
    const lapsed = applyRating(fields, 1, fields.dueAt + 3 * DAY);
    expect(lapsed.lapses).toBe(fields.lapses + 1);
    expect(lapsed.fsrsState).toBe("relearning");
    expect(lapsed.elapsedDays).toBeGreaterThan(0);
  });

  it("maps rows to cards and back without loss", () => {
    const fields = applyRating(newCardFields(AT), 3, AT);
    expect(fromCard(toCard(fields), fields.elapsedDays)).toEqual(fields);
    const fresh = newCardFields(AT);
    expect(fromCard(toCard(fresh), 0)).toEqual(fresh);
  });
});
