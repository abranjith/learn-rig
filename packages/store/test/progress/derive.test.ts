import { beforeEach, describe, expect, it } from "vitest";
import {
  aliasesFrom,
  deriveMastery,
  deriveStreak,
  deriveXp,
  firstCorrectAnswers,
  levelFor,
  NO_ALIASES,
  PROGRESS_RULES,
  ratingXp,
  streakDays,
} from "../../src/index.js";
import { ev, OTHER_RIG, RIG, RUN, RUN_2 } from "../support/events.js";

beforeEach(() => ev.reset());

const renamed = aliasesFrom([
  { rigUuid: RIG, entity: "item", aliasId: "old-item", canonicalId: "item-one" },
  { rigUuid: RIG, entity: "node", aliasId: "old-node", canonicalId: "node-one" },
]);

describe("deriveXp", () => {
  it("awards the follow-up XP only for the earliest correct answer to each question", () => {
    const events = [
      ev.answer("node-one", "item-one", true),
      ev.answer("node-one", "item-one", true),
      ev.answer("node-one", "item-two", false),
      ev.resetLayer("node-one"),
      ev.answer("node-one", "item-two", true),
      ev.answer("node-one", "item-two", true),
    ];
    expect(deriveXp(events, NO_ALIASES)).toBe(2 * PROGRESS_RULES.followUpXp);
    expect([...firstCorrectAnswers(events, NO_ALIASES)]).toEqual([1, 5]);
  });

  it("counts a renamed question once", () => {
    const events = [
      ev.answer("node-one", "old-item", true),
      ev.answer("node-one", "item-one", true),
    ];
    expect(deriveXp(events, renamed)).toBe(10);
    expect(deriveXp(events, NO_ALIASES)).toBe(20);
  });

  it("keeps the same question in two rigs apart", () => {
    const events = [
      ev.answer("node-one", "item-one", true),
      ev.answer("node-one", "item-one", true, { rigUuid: OTHER_RIG }),
    ];
    expect(deriveXp(events, NO_ALIASES)).toBe(20);
  });

  it("earns review XP for recalled ratings and run XP only for a finished run with a rating", () => {
    const events = [
      ev.rated("item-one", 1),
      ev.rated("item-two", 2),
      ev.rated("item-three", 3, RUN, 3),
      ev.rated("item-four", 4),
      ev.finished(RUN),
      ev.finished(RUN),
      ev.finished(RUN_2),
    ];
    expect(deriveXp(events, NO_ALIASES)).toBe(0 + 1 + 3 + 1 + PROGRESS_RULES.runFinishedXp);
  });

  it("gives no run XP to an unfinished run", () => {
    expect(deriveXp([ev.rated("item-one", 3)], NO_ALIASES)).toBe(1);
  });

  it("caps and floors the combo", () => {
    expect(ratingXp(3, 9)).toBe(PROGRESS_RULES.maxCombo);
    expect(ratingXp(3, 0)).toBe(1);
    expect(ratingXp(1, 3)).toBe(0);
  });

  it("is zero for an empty ledger", () => {
    expect(deriveXp([], NO_ALIASES)).toBe(0);
  });
});

describe("levelFor", () => {
  it.each([
    [0, 1, 0, 100],
    [99, 1, 0, 100],
    [100, 2, 100, 300],
    [299, 2, 100, 300],
    [300, 3, 300, 600],
    [999, 4, 600, 1000],
    [1000, 5, 1000, 1500],
    [-5, 1, 0, 100],
    [1_000_000, 141, 987_000, 1_001_100],
  ])("%i XP is level %i", (xp, level, levelStartXp, nextLevelXp) => {
    expect(levelFor(xp)).toEqual({ level, levelStartXp, nextLevelXp });
  });
});

describe("deriveStreak", () => {
  const day = (offset: number) => {
    const date = new Date(Date.UTC(2026, 11, 16 + offset));
    return date.toISOString().slice(0, 10);
  };

  it("counts a read plus an answer on the same layer and day", () => {
    const events = [
      ev.read("node-one", 0, day(0)),
      ev.answer("node-one", "item", false, { localDay: day(0) }),
    ];
    expect(deriveStreak(events, day(0), NO_ALIASES)).toMatchObject({
      days: 1,
      best: 1,
      todayDone: true,
      atRisk: false,
    });
  });

  it("does not count a read alone, an answer alone, or an answer on another layer or day", () => {
    const events = [
      ev.read("node-one", 0, day(0)),
      ev.answer("node-two", "item", true, { localDay: day(0) }),
      ev.answer("node-one", "item", true, { level: 1, localDay: day(0) }),
      ev.answer("node-one", "item", true, { localDay: day(1) }),
    ];
    expect(streakDays(events, NO_ALIASES).size).toBe(0);
  });

  it("matches a read and an answer recorded under a node's old and new ids", () => {
    const events = [
      ev.read("old-node", 0, day(0)),
      ev.answer("node-one", "item", true, { localDay: day(0) }),
    ];
    expect([...streakDays(events, renamed)]).toEqual([day(0)]);
  });

  it("counts a finished run with a rating, but not an empty one", () => {
    const events = [
      ev.rated("item", 1, RUN, 1, day(-1)),
      ev.finished(RUN, day(-1)),
      ev.finished(RUN_2, day(0)),
    ];
    expect([...streakDays(events, NO_ALIASES)]).toEqual([day(-1)]);
  });

  it("ends yesterday with atRisk when today is not done, and resets after a gap", () => {
    const events = [
      ev.rated("a", 3, RUN, 1, day(-4)),
      ev.finished(RUN, day(-4)),
      ev.read("n", 0, day(-2)),
      ev.answer("n", "i", true, { localDay: day(-2) }),
      ev.read("n", 0, day(-1)),
      ev.answer("n", "i", true, { localDay: day(-1) }),
    ];
    expect(deriveStreak(events, day(0), NO_ALIASES)).toMatchObject({
      days: 2,
      best: 2,
      todayDone: false,
      atRisk: true,
    });
    expect(deriveStreak(events, day(1), NO_ALIASES)).toMatchObject({ days: 0, atRisk: false });
  });

  it("reports the longest run as best", () => {
    const events = [-10, -9, -8, -2].flatMap((offset) => [
      ev.read("n", 0, day(offset)),
      ev.answer("n", "i", true, { localDay: day(offset) }),
    ]);
    expect(deriveStreak(events, day(0), NO_ALIASES)).toMatchObject({ days: 0, best: 3 });
  });

  it("crosses month and year boundaries", () => {
    const days = ["2026-12-31", "2027-01-01"];
    const events = days.flatMap((localDay) => [
      ev.read("n", 0, localDay),
      ev.answer("n", "i", true, { localDay }),
    ]);
    expect(deriveStreak(events, "2027-01-01", NO_ALIASES)).toMatchObject({ days: 2, best: 2 });
  });
});

describe("deriveMastery", () => {
  const derive = (
    events: ReturnType<typeof ev.read>[],
    reviewStates: { itemId: string; nodeId: string; stability: number }[] = [],
    aliases = NO_ALIASES,
  ) => deriveMastery({ rigUuid: RIG, events, reviewStates, aliases });

  it("leaves a node with no progress out (unseen)", () => {
    expect(derive([]).size).toBe(0);
  });

  it("marks a read node as studied", () => {
    expect(derive([ev.read("node-one")]).get("node-one")).toBe("studied");
  });

  it("needs two distinct correct questions at one level for checked", () => {
    expect(
      derive([
        ev.read("node-one"),
        ev.answer("node-one", "a", true),
        ev.answer("node-one", "a", true),
        ev.answer("node-one", "b", false),
      ]).get("node-one"),
    ).toBe("studied");
    expect(
      derive([
        ev.answer("node-one", "a", true),
        ev.answer("node-one", "b", true, { level: 1 }),
      ]).get("node-one"),
    ).toBeUndefined();
    expect(
      derive([
        ev.read("node-one"),
        ev.answer("node-one", "a", true),
        ev.answer("node-one", "b", true),
      ]).get("node-one"),
    ).toBe("checked");
  });

  it("counts correct answers only at a level the learner has read", () => {
    expect(
      derive([ev.answer("node-one", "a", true), ev.answer("node-one", "b", true)]).get("node-one"),
    ).toBeUndefined();
    expect(
      derive([
        ev.read("node-one", 1),
        ev.answer("node-one", "a", true),
        ev.answer("node-one", "b", true),
      ]).get("node-one"),
    ).toBe("studied");
    expect(
      derive([
        ev.answer("node-one", "a", true),
        ev.answer("node-one", "b", true),
        ev.read("node-one"),
      ]).get("node-one"),
    ).toBe("checked");
  });

  it("keeps checked when the learner goes deeper", () => {
    expect(
      derive([
        ev.read("node-one"),
        ev.answer("node-one", "a", true),
        ev.answer("node-one", "b", true),
        ev.read("node-one", 1),
        ev.answer("node-one", "c", false, { level: 1 }),
      ]).get("node-one"),
    ).toBe("checked");
  });

  it("needs two mature review items of any kind for retained", () => {
    const events = [ev.read("node-one")];
    expect(
      derive(events, [
        { itemId: "q", nodeId: "node-one", stability: 21 },
        { itemId: "card", nodeId: "node-one", stability: 30 },
      ]).get("node-one"),
    ).toBe("retained");
    expect(
      derive(events, [
        { itemId: "q", nodeId: "node-one", stability: 21 },
        { itemId: "card", nodeId: "node-one", stability: 20.9 },
      ]).get("node-one"),
    ).toBe("studied");
  });

  it("counts progress under a former node or item id for the current node", () => {
    const result = derive(
      [
        ev.read("old-node"),
        ev.answer("old-node", "old-item", true),
        ev.answer("node-one", "item-one", true),
        ev.answer("node-one", "item-two", true),
      ],
      [],
      renamed,
    );
    expect(result.get("node-one")).toBe("checked");
    expect(result.has("old-node")).toBe(false);
  });

  it("ignores other rigs", () => {
    expect(derive([ev.read("node-one", 0, "2026-12-16", OTHER_RIG)]).size).toBe(0);
  });
});
