import type { JobRequest } from "../api/jobs.js";
import { expectedLayer } from "../coverage/applicability.js";
import { levelIndex } from "../ids.js";
import type { Rig } from "../model.js";
import { partCovers } from "./parts.js";

/** How a request on a course goes on: at once, through a plan, or after a look at what changes. */
export type UpdatePath =
  | { readonly path: "now" }
  | { readonly path: "plan"; readonly chapters: readonly string[]; readonly level: string }
  | { readonly path: "preview" };

const NOW: UpdatePath = { path: "now" };

/**
 * The rule for what needs a plan (FEAT-030 section 1.1), for the app, the server and the command
 * line. Depth is set per chapter, so a new lesson at a depth that no part covers needs a plan for
 * the whole chapter. A course without any parts, or with an outline that isn't approved, never
 * does; other checks handle the latter. Pure.
 */
export function updatePath(rig: Rig, request: Pick<JobRequest, "op" | "args">): UpdatePath {
  if (rig.curriculum?.status !== "approved") return NOW;
  const { op, args } = request as JobRequest;
  if (op === "refresh") {
    return args.checkOnly || args.expect !== undefined ? NOW : { path: "preview" };
  }
  if (op !== "author" || args.bridgesOnly || rig.manifest.phases.length === 0) return NOW;
  const { level, tracks, node, nodes } = args;
  const topics = node === undefined ? nodes : [node];
  const depth = levelIndex(level);
  const chapters = rig.curriculum.tracks
    .filter((track) => !track.retired && (tracks === undefined || tracks.includes(track.id)))
    .filter((track) => !rig.manifest.phases.some((p) => partCovers(p, { track: track.id, level })))
    .filter((track) =>
      track.nodes.some(
        (item) =>
          (topics === undefined || topics.includes(item.id)) &&
          expectedLayer(item, level) &&
          !rig.content.get(item.id)?.layers.some((layer) => layer.level === depth),
      ),
    )
    .map(({ id }) => id);
  return chapters.length === 0 ? NOW : { path: "plan", chapters, level };
}
