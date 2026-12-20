import { levelFor } from "@learn-rig/contract";
import { expect, it } from "vitest";
import {
  challengeTotals,
  journeyHeadline,
  levelUpMoment,
  RANKS,
  rankFor,
  ringProgress,
  stickerCourse,
  streakWeek,
} from "../../../src/features/journey/journey-model.js";
import { summary } from "../../support/fake-api.js";

it("maps ranks and next thresholds", () => {
  expect(RANKS.map((r) => r.fromXp)).toEqual([0, 100, 600, 1500, 3600]);
  expect([0, -1, 2.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(rankFor).join(" ")).toBe(
    "seed seed seed seed sprout sprout sapling sapling bloom bloom bloom grove grove grove grove",
  );
  const head = (xp: number) => journeyHeadline({ ...summary, xp, ...levelFor(xp) });
  expect(head(42)).toMatchObject({
    toNextLevel: 58,
    nextRank: { id: "sprout", atNextLevel: true },
  });
  expect(head(100).nextRank).toEqual({ id: "sapling", atNextLevel: false, atXp: 600 });
  expect(head(1000).nextRank?.atNextLevel).toBe(true);
  expect(head(3600).nextRank).toBeUndefined();
  expect(
    [90, 100, 200, 350].map((xp) => ringProgress({ ...summary, ...levelFor(100), xp })),
  ).toEqual([0, 0, 0.5, 1]);
});
it("walks back through learned days and savers", () => {
  const week = (days: number, todayDone = true, covered: string[] = [], date = "2026-12-19") =>
    streakWeek(date, { days, todayDone, covered })
      .map((d) => d.state[0])
      .join("");
  expect(week(1)).toBe("mmmmmlu");
  expect(week(3, false)).toBe("mmlllou");
  expect(week(5, true, ["2026-12-16"])).toBe("llslllu");
  expect(week(99)).toBe("llllllu");
  expect(week(0, false)).toBe("mmmmmou");
  expect(week(1, true, [], "2026-12-14")).toBe("luuuuuu");
});
it("filters courses", () => {
  const base = {
    uuid: "a",
    title: "A",
    nodes: 1,
    availability: "available",
    challenges: { total: 2, won: 1 },
  } as const;
  const profile = {
    rigs: [
      base,
      { ...base, uuid: "b", challenges: { total: 0, won: 0 } },
      { ...base, uuid: "c", availability: "missing" as const },
    ],
  };
  expect(challengeTotals(profile)).toMatchObject({ total: 2, won: 1, courses: [{ uuid: "a" }] });
  expect(["b", "c", "?"].map((q) => stickerCourse(profile, q))).toEqual(["b", "a", "a"]);
  expect(stickerCourse({ rigs: [] })).toBeUndefined();
});
it("celebrates only increases, once even across multiple levels", () => {
  for (const seen of [undefined, 3, 4]) expect(levelUpMoment(seen, { level: 3 })).toBeUndefined();
  expect(levelUpMoment(2, { level: 3 })?.rankChanged).toBe(false);
  for (const seen of [1, 3])
    expect(levelUpMoment(seen, { level: 4 })).toMatchObject({
      from: seen,
      to: 4,
      rankChanged: true,
    });
});
