import type { MasteryState } from "@learn-rig/ui";
import { type Coverage, type Curriculum, writtenLevels } from "../rig-home/topic-list.js";

export function mapModel(
  curriculum: Curriculum,
  coverage: Coverage,
  mastery: ReadonlyMap<string, MasteryState>,
  revealed?: Readonly<Record<string, boolean>>,
) {
  const groups = curriculum.tracks
    .filter((track) => !track.retired)
    .map((track) => ({
      id: track.id,
      title: track.title,
    }));
  const nodes = curriculum.tracks
    .filter((track) => !track.retired)
    .flatMap((track) => {
      const cells = coverage.tracks.find(({ id }) => id === track.id)?.nodes;
      return track.nodes
        .filter((node) => !node.retired)
        .map((node) => ({
          id: node.id,
          track: track.id,
          trackTitle: track.title,
          revealed: revealed?.[node.id] ?? true,
          title: node.title,
          role: node.role,
          requires: node.requires,
          levels: coverage.levels.map(({ id }) => id),
          written: writtenLevels(
            coverage,
            cells?.find(({ id }) => id === node.id),
          ).map(({ id }) => id),
          mastery: mastery.get(node.id) ?? "unseen",
        }));
    });
  const active = new Set(nodes.map(({ id }) => id));
  const edges = nodes.flatMap((node) =>
    [...new Set(node.requires)]
      .filter((id) => active.has(id))
      .map((source) => ({ id: `${source}:${node.id}`, source, target: node.id })),
  );
  for (const group of groups) {
    const concept = nodes.find((node) => node.track === group.id && node.role === "concept");
    if (!concept || concept.requires.length) continue;
    for (const node of nodes.filter(
      (node) => node.track === group.id && node.role === "overview",
    )) {
      edges.push({ id: `${node.id}:${concept.id}`, source: node.id, target: concept.id });
    }
  }
  return { groups, nodes, edges };
}

export type MapModel = ReturnType<typeof mapModel>;
export type MapTopic = MapModel["nodes"][number];

export type { MasteryState };
