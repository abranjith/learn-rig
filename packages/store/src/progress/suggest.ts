import type { MasteryStateValue } from "@learn-rig/contract";

export interface SuggestRig {
  uuid: string;
  title: string;
  /** Id of the rig's latest `layer_read` event, or 0: rigs read recently come first. */
  lastReadEventId: number;
  /** Active nodes in suggested order. */
  nodes: readonly {
    id: string;
    title: string;
    role: "concept" | "overview" | "boss";
    requires: readonly string[];
    /** The first written level, or undefined when nothing is written. */
    firstLevel: string | undefined;
  }[];
  mastery: ReadonlyMap<string, MasteryStateValue>;
}

export interface Suggestion {
  rigUuid: string;
  rigTitle: string;
  nodeId: string;
  nodeTitle: string;
  level: string;
}

/**
 * Pure: the next topic of each rig, at most `limit` in all. A suggestion is the first node in
 * suggested order that is not a boss, has a written layer, is unseen, and whose prerequisites are
 * all at least studied.
 */
export function suggestNextNodes(rigs: readonly SuggestRig[], limit = 3): Suggestion[] {
  const result: Suggestion[] = [];
  const ordered = [...rigs].sort(
    (a, b) => b.lastReadEventId - a.lastReadEventId || a.title.localeCompare(b.title),
  );
  for (const rig of ordered) {
    if (result.length >= limit) break;
    const state = (id: string) => rig.mastery.get(id) ?? "unseen";
    const next = rig.nodes.find(
      (node) =>
        node.role !== "boss" &&
        node.firstLevel !== undefined &&
        state(node.id) === "unseen" &&
        node.requires.every((id) => state(id) !== "unseen"),
    );
    if (next?.firstLevel)
      result.push({
        rigUuid: rig.uuid,
        rigTitle: rig.title,
        nodeId: next.id,
        nodeTitle: next.title,
        level: next.firstLevel,
      });
  }
  return result;
}
