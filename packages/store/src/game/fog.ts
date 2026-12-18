import type { MasteryStateValue } from "@learn-rig/contract";
import type { NodeTrack } from "../progress/mastery.js";
/** Only active overviews can obscure a region. Visibility never controls access. */
export function deriveFog({
  nodes,
  mastery,
}: {
  nodes: readonly (NodeTrack & { id: string })[];
  mastery: Readonly<Record<string, MasteryStateValue>>;
}) {
  const studied = (id: string) => (mastery[id] ?? "unseen") !== "unseen";
  const overviews = nodes.filter((n) => n.role === "overview");
  const hidden = new Set(overviews.map((n) => n.trackId));
  for (const n of overviews) if (studied(n.id)) hidden.delete(n.trackId);
  return new Set(
    nodes
      .filter((n) => n.role === "overview" || studied(n.id) || !hidden.has(n.trackId))
      .map((n) => n.id),
  );
}
