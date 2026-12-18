import { expect, it } from "vitest";
import { dailyQuests, dueAtDayStart, questProgress } from "../../src/game/quests.js";
import { deriveXp, type LedgerEvent, NO_ALIASES } from "../../src/index.js";
import { ev, RUN, RUN_2 } from "../support/events.js";

const day = "2026-12-16";
it.each([0, 1, 5, 7])("selects distinct eligible variants with %i due", (dueToday) => {
  const draws = Array.from({ length: 30 }, (_, i) =>
    dailyQuests(`2026-12-${String(i + 1).padStart(2, "0")}`, { dueToday }),
  );
  expect(new Set(draws.map((q) => q[0]?.target)).size).toBe(2);
  expect(draws[15]).toEqual(dailyQuests(day, { dueToday }));
  for (const draw of draws) {
    expect(new Set(draw.map((q) => q.kind)).size).toBe(3);
    expect(draw[0]?.kind).toBe("read");
    expect(["correct", "layers"]).toContain(draw[1]?.kind);
    expect(
      dueToday
        ? ["review_run", "recall", "combo"].slice(0, dueToday < 5 ? 1 : dueToday < 7 ? 2 : 3)
        : ["correct", "layers"],
    ).toContain(draw[2]?.kind);
  }
});
it("counts unique learning and rated runs", () => {
  const events = [
    ev.read("n", 0, day),
    ev.read("n", 0, day),
    ev.answer("n", "i", true, { localDay: day }),
    ev.answer("n", "i", true, { localDay: day }),
    ev.rated("i", 2, RUN, 3, day),
    ev.rated("j", 1, RUN, 1, day),
    ev.finished(RUN, day),
    ev.finished(RUN_2, day),
  ];
  for (const kind of ["read", "correct", "layers", "review_run", "recall", "combo"] as const) {
    expect(questProgress({ kind }, events, NO_ALIASES, day)).toBe(kind === "combo" ? 3 : 1);
    expect(questProgress({ kind }, events, NO_ALIASES, "2026-12-17")).toBe(0);
  }
  const q: LedgerEvent = {
    ...ev.finished(RUN, day),
    type: "quest_completed",
    data: { quest_key: "old:9", quest_day: day },
  };
  expect(deriveXp([q, q], NO_ALIASES)).toBe(15);
});
it("holds the due count across rescheduling at the learning boundary", () => {
  const at = new Date(2026, 11, 16, 4).getTime(),
    tomorrow = at + 86400000;
  const base = { createdAt: at - 1, dueAt: at, lastReviewAt: null };
  expect(
    dueAtDayStart(
      [
        base,
        { ...base, createdAt: at },
        { ...base, dueAt: tomorrow },
        { ...base, dueAt: tomorrow, lastReviewAt: at },
      ],
      day,
      4,
    ),
  ).toBe(2);
});
