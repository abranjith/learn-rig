import type { Edge, Node } from "@xyflow/react";
import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";
import type { MapModel, MapTopic } from "./map-model.js";

const width = 220;
const height = 118;
const elk = new ELK();
const trackKey = (id: string) => `track:${id}`;
export type TopicNode = Node<{ topic: MapTopic }, "topic">;

export async function layoutMap({
  groups,
  nodes,
  edges,
}: MapModel): Promise<{ nodes: Node[]; edges: Edge[] }> {
  const graph = await elk.layout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.spacing.nodeNode": "32",
      "elk.layered.spacing.nodeNodeBetweenLayers": "48",
    },
    children: groups.map((group) => ({
      id: trackKey(group.id),
      layoutOptions: { "elk.padding": "[top=46,left=18,bottom=18,right=18]" },
      width,
      height: 62,
      children: nodes
        .filter(({ track }) => track === group.id)
        .map(({ id }) => ({ id, width, height })),
    })),
    edges: edges.map(({ id, source, target }) => ({ id, sources: [source], targets: [target] })),
  });
  const byTopic = new Map(nodes.map((topic) => [topic.id, topic]));
  const groupTitles = new Map(groups.map((group) => [trackKey(group.id), group.title]));
  const position = (node: ElkNode) => ({ x: node.x ?? 0, y: node.y ?? 0 });
  const result: Node[] = [];
  for (const group of graph.children ?? []) {
    result.push({
      id: group.id,
      position: position(group),
      data: { label: groupTitles.get(group.id) },
      type: "track",
      width: group.width,
      height: group.height,
      selectable: false,
      focusable: false,
    });
    for (const node of group.children ?? []) {
      const topic = byTopic.get(node.id);
      if (!topic) continue;
      const mapNode: TopicNode = {
        id: node.id,
        parentId: group.id,
        position: position(node),
        data: { topic },
        type: "topic",
        width,
        height,
        selectable: false,
        focusable: false,
      };
      result.push(mapNode);
    }
  }
  return { nodes: result, edges };
}

const cache = new Map<string, ReturnType<typeof layoutMap>>();

/** Keep layouts across tab switches, with a bounded cache for large libraries. */
export function cachedMapLayout(model: MapModel) {
  const key = JSON.stringify(model);
  const existing = cache.get(key);
  if (existing) return existing;
  if (cache.size >= 20) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  const layout = layoutMap(model).catch((error: unknown) => {
    cache.delete(key);
    throw error;
  });
  cache.set(key, layout);
  return layout;
}
