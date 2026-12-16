import { flowTheme, Skeleton, Text, useThemeTokens } from "@learn-rig/ui";
import { Background, Controls, type NodeProps, ReactFlow } from "@xyflow/react";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import type { AvailableRig } from "../rig-home/topic-list.js";
import { cachedMapLayout, type layoutMap } from "./layout.js";
import { mapModel } from "./map-model.js";
import { MapNode, MapRig } from "./map-node.js";
import "@xyflow/react/dist/style.css";

const unseen = new Map();
const nodeTypes = {
  topic: MapNode,
  track: ({ data }: NodeProps) => (
    <div className="size-full rounded-lg border border-border bg-surface-sunken px-3 py-2 font-semibold">
      {String(data.label)}
    </div>
  ),
};

export function ConceptMap({ rig, onFallback }: { rig: AvailableRig; onFallback: () => void }) {
  const model = useMemo(
    () => mapModel(rig.curriculum, rig.coverage, unseen),
    [rig.curriculum, rig.coverage],
  );
  const [result, setResult] = useState<{
    model: typeof model;
    layout: Awaited<ReturnType<typeof layoutMap>>;
  }>();
  const theme = flowTheme(useThemeTokens());
  useEffect(() => {
    let active = true;
    void cachedMapLayout(model).then(
      (layout) => {
        if (active) setResult({ model, layout });
      },
      () => {
        if (active) onFallback();
      },
    );
    return () => {
      active = false;
    };
  }, [model, onFallback]);
  if (!model.nodes.length) return <Text>No active topics.</Text>;
  if (result?.model !== model)
    return <Skeleton className="h-128" aria-label="Laying out the map" />;
  const style = {
    "--xy-background-color": theme.background,
    "--xy-edge-stroke": theme.edge,
    "--xy-edge-stroke-selected": theme.edgeActive,
    "--xy-controls-button-background-color": theme.node.background,
    "--xy-controls-button-color": theme.node.text,
    "--xy-controls-button-border-color": theme.node.border,
  } as CSSProperties;
  return (
    <section
      aria-label="Concept map"
      className="h-128 overflow-hidden rounded-lg border border-border"
    >
      <MapRig.Provider value={rig.uuid}>
        <ReactFlow
          nodes={result.layout.nodes}
          edges={result.layout.edges}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          className={theme.colorMode}
          style={style}
          fitView
          minZoom={0.1}
          maxZoom={2}
          fitViewOptions={{ padding: 0.16, maxZoom: 1 }}
          proOptions={{ hideAttribution: true }}
        >
          <Background color={theme.dots} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </MapRig.Provider>
    </section>
  );
}
