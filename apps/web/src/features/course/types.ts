import type { RigDetail } from "@learn-rig/contract";
export type AvailableRig = Extract<RigDetail, { availability: "available" }>;
export type Curriculum = AvailableRig["curriculum"];
export type Coverage = AvailableRig["coverage"];

type CoverageNode = Coverage["tracks"][number]["nodes"][number];

export function writtenLevels(coverage: Coverage, node?: CoverageNode) {
  return coverage.levels.filter(
    ({ id }) => node?.levels[id] === "draft" || node?.levels[id] === "reviewed",
  );
}

export type CourseView = "map" | "list";
export function parseCourseView(view: string | null): CourseView {
  return view === "list" ? "list" : "map";
}
export type { MasteryState } from "@learn-rig/ui";
