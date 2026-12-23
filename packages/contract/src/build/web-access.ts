import type { Rig } from "../model.js";

/** A single active planned page isolates web access for the entire course. */
export function courseWebAccess(rig: Rig): "live" | "provided" {
  const { local, mcp } = rig.manifest.sourcePolicy;
  if (!local.length && !mcp.length) return "live";
  const planned = rig.curriculum?.tracks.some(
    (track) =>
      !track.retired &&
      track.nodes.some(
        (node) =>
          !node.retired && rig.content.get(node.id)?.planned.some(({ via }) => via.type === "web"),
      ),
  );
  return planned ? "provided" : "live";
}
