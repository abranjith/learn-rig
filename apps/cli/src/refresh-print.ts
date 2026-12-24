import { describeRefresh, type RefreshPreviewReport, rewriteLines } from "@learn-rig/runner";

/** What the check found and what a rewrite would do. */
export function printRefreshPreview(report: RefreshPreviewReport): string {
  return [...describeRefresh(report), ...rewriteLines(report)].join("\n");
}

export function printRefreshCheck(report: RefreshPreviewReport, rig: string): string {
  return [
    printRefreshPreview(report),
    ...(report.rewrite.length === 0
      ? []
      : [`To regenerate affected lessons, run rig refresh ${rig}.`]),
  ].join("\n");
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function rewriteQuestion({ rewrite }: Pick<RefreshPreviewReport, "rewrite">): string {
  const lessons = rewrite.flatMap(({ levels }) => levels).length;
  const comparisons = rewrite.flatMap(({ bridges }) => bridges).length;
  const parts = [
    ...(lessons === 0 ? [] : [count(lessons, "lesson")]),
    ...(comparisons === 0 ? [] : [count(comparisons, "comparison")]),
  ];
  return `Rewrite ${parts.join(" and ")} now?`;
}
