import { partCovers } from "@learn-rig/contract";
import type { AvailableRig } from "./types.js";

/** The depths no part of the course writes for a chapter, from shallow to deep. */
export function openDepths(
  rig: Pick<AvailableRig, "manifest" | "phases">,
  chapter: string,
): string[] {
  return rig.manifest.levels
    .map(({ id }) => id)
    .filter((level) => !rig.phases.some((part) => partCovers(part, { track: chapter, level })));
}

/**
 * The chapters whose new lessons at a depth need a plan first. The same rule as `updatePath` in
 * the contract, which has the whole course; the server applies that one.
 */
export function chaptersToPlan(
  rig: AvailableRig,
  {
    level,
    tracks,
    node,
    bridgesOnly,
  }: {
    readonly level: string;
    readonly tracks?: readonly string[] | undefined;
    readonly node?: string | undefined;
    readonly bridgesOnly?: boolean | undefined;
  },
): string[] {
  if (bridgesOnly || rig.phases.length === 0 || rig.curriculum.status !== "approved") return [];
  return rig.curriculum.tracks
    .filter(({ id, retired }) => !retired && (tracks === undefined || tracks.includes(id)))
    .filter(({ id }) => openDepths(rig, id).includes(level))
    .filter(({ id }) =>
      rig.coverage.tracks
        .find((track) => track.id === id)
        ?.nodes.some(
          (item) => (node === undefined || item.id === node) && item.levels[level] === "none",
        ),
    )
    .map(({ id }) => id);
}
