import { FlowMap, ModalDialog, Skeleton } from "@learn-rig/ui";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMastery } from "../../api/queries.js";
import { mapCopy as copy, hiddenLabel, topicLabel } from "../../copy/map.js";
import { mastery } from "../../copy/mastery.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import { ErrorView } from "../shell/error-view.js";
import { connectorPath } from "./geometry.js";
import { type FlowBlock, type LaneLayout, laneLayout } from "./layout.js";
import { blockStatus, peekModel } from "./peek.js";
import { PeekPanel } from "./peek-panel.js";
import type { AvailableRig } from "./types.js";

const legend = {
  new: mastery.unseen,
  read: mastery.studied,
  next: copy.next,
  hidden: copy.secret,
  challenge: copy.challenge,
};
export function useCourseLayout(rig: AvailableRig) {
  const progress = useMastery(rig.uuid);
  const game = useGameChrome();
  const data = progress.data;
  const layout = useMemo(
    () =>
      laneLayout({
        curriculum: rig.curriculum,
        coverage: rig.coverage,
        levels: rig.manifest.levels,
        mastery: data?.nodes,
        revealed: game ? data?.revealed : undefined,
      }),
    [rig, data, game],
  );
  return { layout, progress };
}
export function blockProps(b: FlowBlock) {
  const hidden = b.state === "hidden";
  const stateLabel = hidden ? copy.hint : blockStatus(b);
  return {
    id: b.id,
    state: b.state,
    title: hidden ? copy.hidden : b.title,
    stateLabel,
    accessibleName: hidden ? hiddenLabel : topicLabel(b.title, stateLabel.toLowerCase()),
  };
}
export function FlowMapView({
  rig,
  quiet = false,
}: {
  rig: AvailableRig;
  /** The page's ink button is somewhere else. */
  quiet?: boolean;
}) {
  const { layout, progress } = useCourseLayout(rig);
  if (progress.isPending) return <Skeleton className="h-64" aria-label={copy.loading} />;
  return (
    <>
      {progress.error && <ErrorView error={progress.error} retry={() => void progress.refetch()} />}
      <CourseMap key={rig.uuid} rig={rig} layout={layout} quiet={quiet} />
    </>
  );
}
function CourseMap({
  rig,
  layout,
  quiet,
}: {
  rig: AvailableRig;
  layout: LaneLayout;
  quiet: boolean;
}) {
  const [selected, setSelected] = useState<string>();
  const [narrow, setNarrow] = useState(false);
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(false);
  useLayoutEffect(() => {
    if (!row.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry?.contentRect.width) return;
      const small =
        entry.contentRect.width <
        52 * (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
      setNarrow(small);
      if (!small) setOpen(false);
    });
    observer.observe(row.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!focus) return;
    const target = document.getElementById("peek-action") ?? document.getElementById("peek-title");
    target?.focus();
    setFocus(false);
  }, [focus]);
  const lanes = useMemo(
    () =>
      layout.lanes.map((l) => ({
        ...l,
        progressText: copy.progress(l.read, l.total),
        blocks: l.blocks.map(blockProps),
      })),
    [layout],
  );
  const blocks = layout.lanes.flatMap((l) => l.blocks);
  const block =
    blocks.find((b) => b.id === selected) ??
    blocks.find((b) => b.id === layout.upNext) ??
    blocks[0];
  if (!block) return <p>{copy.none}</p>;
  const model = peekModel(block, layout, rig.uuid);
  const panel = (
    <PeekPanel
      model={model}
      secondary={(quiet || rig.hasPendingChangeSet) && !narrow}
      close={narrow ? () => setOpen(false) : undefined}
    />
  );
  return (
    <div ref={row} className="flex flex-wrap items-start gap-4">
      <div className="min-w-0 flex-[999_1_35rem] space-y-3">
        <FlowMap
          label={copy.label}
          lanes={lanes}
          connectors={layout.connectors}
          pathFor={connectorPath}
          legend={legend}
          selectedId={block.id}
          panelId="topic-peek"
          onSelect={setSelected}
          onActivate={(_, keyboard) => {
            if (narrow) setOpen(true);
            else if (keyboard) setFocus(true);
          }}
        />
        {layout.lanes.some((l) => l.hasHidden) && (
          <p className="text-sm text-fg-muted">{copy.revealHint}</p>
        )}
        <span className="sr-only" aria-live="polite">
          {copy.selected(model.title)}
        </span>
      </div>
      {narrow ? (
        <div className="contents" id="topic-peek">
          <ModalDialog open={open} onOpenChange={setOpen} label={model.title} className="lr-sheet">
            {panel}
          </ModalDialog>
        </div>
      ) : (
        <aside
          className="sticky top-4 flex-[1_1_16rem] rounded-xl border border-border bg-surface shadow-sm"
          id="topic-peek"
          aria-labelledby="peek-title"
          onKeyDown={(e) => {
            if (e.key === "Escape")
              row.current
                ?.querySelector<HTMLButtonElement>('[data-topic][aria-current="true"]')
                ?.focus();
          }}
        >
          {panel}
        </aside>
      )}
    </div>
  );
}
