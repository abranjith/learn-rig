import { describeRefresh, type RefreshReport } from "@learn-rig/runner";

export function printRefreshCheck(report: RefreshReport, rig: string): string {
  return [
    ...describeRefresh(report),
    `To regenerate affected lessons, run rig refresh ${rig}.`,
  ].join("\n");
}
