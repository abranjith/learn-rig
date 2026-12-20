import type { LaneLayout } from "./layout.js";
export function courseSummary(
  { summary }: LaneLayout,
  arena?: { counts: { passed: number; bosses: number } },
) {
  return {
    topicsRead: summary.read,
    topicsTotal: summary.total,
    ...(arena?.counts.bosses && {
      challenges: { passed: arena.counts.passed, total: arena.counts.bosses },
    }),
  };
}
