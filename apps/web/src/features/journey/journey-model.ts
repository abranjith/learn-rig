import { levelStartXp, type Profile, type ProgressSummary } from "@learn-rig/contract";

const stages = [
  ["seed", 1],
  ["sprout", 2],
  ["sapling", 4],
  ["bloom", 6],
  ["grove", 9],
] as const;
export type RankId = (typeof stages)[number][0];
export const RANKS: readonly { id: RankId; fromLevel: number; fromXp: number }[] = stages.map(
  ([id, fromLevel]) => ({
    id,
    fromLevel,
    fromXp: levelStartXp(fromLevel),
  }),
);
export function rankFor(level: number): RankId {
  return Number.isInteger(level)
    ? (RANKS.findLast((r) => r.fromLevel <= level)?.id ?? "seed")
    : "seed";
}
export function journeyHeadline({ level, xp, nextLevelXp }: ProgressSummary) {
  const next = RANKS.find((r) => r.fromLevel > level);
  return {
    level,
    xp,
    rank: rankFor(level),
    toNextLevel: nextLevelXp - xp,
    ...(next && {
      nextRank: { id: next.id, atXp: next.fromXp, atNextLevel: next.fromLevel === level + 1 },
    }),
  };
}
export function ringProgress({ xp, levelStartXp: start, nextLevelXp: end }: ProgressSummary) {
  return end > start ? Math.max(0, Math.min(1, (xp - start) / (end - start))) : 0;
}
type State = "learned" | "saved" | "missed" | "open" | "upcoming";
export function streakWeek(
  localDay: string,
  streak: Pick<ProgressSummary["streak"], "todayDone" | "covered" | "days">,
  weekStartsOn = 1,
) {
  const today = new Date(localDay);
  const offset = (today.getUTCDay() - weekStartsOn + 7) % 7;
  let remaining = streak.days;
  // Walk only the visible week. A saver bridges a gap without consuming a learning day.
  return Array.from({ length: 7 }, (_, i) => {
    const delta = 6 - i - offset;
    const day = new Date(today);
    day.setUTCDate(day.getUTCDate() + delta);
    const date = day.toISOString().slice(0, 10);
    let state: State = "missed";
    if (delta > 0) state = "upcoming";
    else if (delta === 0 && !streak.todayDone) state = "open";
    else if (remaining > 0) {
      if (streak.covered.includes(date)) state = "saved";
      else {
        state = "learned";
        remaining--;
      }
    }
    return { date, weekday: day.getUTCDay(), isToday: delta === 0, state };
  }).reverse();
}
type Courses = {
  rigs: Pick<Profile["rigs"][number], "availability" | "uuid" | "title" | "nodes">[];
};
export function challengeTotals({
  rigs,
}: {
  rigs: (Courses["rigs"][number] & Pick<Profile["rigs"][number], "challenges">)[];
}) {
  const courses = rigs
    .filter((r) => r.availability === "available" && r.challenges.total > 0)
    .map(({ uuid, title, challenges }) => ({ uuid, title, ...challenges }));
  return {
    courses,
    total: courses.reduce((s, c) => s + c.total, 0),
    won: courses.reduce((s, c) => s + c.won, 0),
  };
}
export function stickerCourse({ rigs }: Courses, requested?: string) {
  const available = rigs.filter((r) => r.availability === "available");
  return (available.find((r) => r.uuid === requested) ?? available.find((r) => r.nodes > 0))?.uuid;
}
export function levelUpMoment(seen: number | undefined, { level }: Pick<ProgressSummary, "level">) {
  if (seen === undefined || level <= seen) return;
  const rankFrom = rankFor(seen),
    rankTo = rankFor(level);
  return { from: seen, to: level, rankFrom, rankTo, rankChanged: rankFrom !== rankTo };
}
