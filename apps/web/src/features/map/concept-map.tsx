import { flowTheme, type MasteryState, Skeleton, Text, useThemeTokens } from "@learn-rig/ui";
import { Background, Controls, type NodeProps, ReactFlow } from "@xyflow/react";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { useMastery } from "../../api/queries.js";
import { mapCopy, masteryLegend } from "../../copy/map.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import type { AvailableRig } from "../rig-home/topic-list.js";
import { cachedMapLayout, type layoutMap } from "./layout.js";
import { mapModel } from "./map-model.js";
import { MapNode, MapRig } from "./map-node.js";
import "@xyflow/react/dist/style.css";

const unseen = new Map<string, MasteryState>();
const nodeTypes = {
  topic: MapNode,
  track: ({ data }: NodeProps) => (
    <div className="size-full rounded-lg border border-border bg-surface-sunken px-3 py-2 font-semibold">
      {String(data.label)}
    </div>
  ),
};

export function ConceptMap({ rig, onFallback }: { rig: AvailableRig; onFallback: () => void }) {
  const { data: progress, isPending: masteryPending } = useMastery(rig.uuid);
  const mastery = useMemo(
    () => (progress ? new Map(Object.entries(progress.nodes)) : unseen),
    [progress],
  );
  const game = useGameChrome();
  const model = useMemo(
    () => mapModel(rig.curriculum, rig.coverage, mastery, game ? progress?.revealed : undefined),
    [rig.curriculum, rig.coverage, mastery, game, progress],
  );
  const [result, setResult] = useState<{
    model: typeof model;
    layout: Awaited<ReturnType<typeof layoutMap>>;
  }>();
  const theme = flowTheme(useThemeTokens());
  useEffect(() => {
    if (masteryPending) return;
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
  }, [model, onFallback, masteryPending]);
  if (!model.nodes.length) return <Text>{mapCopy.noActiveTopics}</Text>;
  if (result?.model !== model)
    return <Skeleton className="h-128" aria-label={mapCopy.layingOutTheMap} />;
  const style = {
    "--xy-background-color": theme.background,
    "--xy-edge-stroke": theme.edge,
    "--xy-edge-stroke-selected": theme.edgeActive,
    "--xy-controls-button-background-color": theme.node.background,
    "--xy-controls-button-color": theme.node.text,
    "--xy-controls-button-border-color": theme.node.border,
  } as CSSProperties;
  return (
    <>
      <section
        aria-label={mapCopy.conceptMap}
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
      <Text>{masteryLegend}</Text>
      {game && <Text tone="muted">{mapCopy.revealHint}</Text>}
    </>
  );
}
