import { FlowShape, Skeleton } from "@learn-rig/ui";
import { useEffect } from "react";
import { Link, useLocation } from "react-router";
import { challengeTitle } from "../../copy/course.js";
import { mapCopy, topicLabel } from "../../copy/map.js";
import { ErrorView } from "../shell/error-view.js";
import { useViewTransitions } from "../shell/use-view-transitions.js";
import { blockProps, useCourseLayout } from "./flow-map-view.js";
import { blockAction } from "./peek.js";
import type { AvailableRig } from "./types.js";

const inks = {
  mint: "text-hl-mint-ink",
  yellow: "text-hl-yellow-ink",
  lilac: "text-hl-lilac-ink",
  sky: "text-hl-sky-ink",
  coral: "text-hl-coral-ink",
};
export function TopicList({ rig }: { rig: AvailableRig }) {
  const { layout, progress } = useCourseLayout(rig);
  const { hash } = useLocation();
  const viewTransition = useViewTransitions();
  useEffect(() => {
    if (!progress.isPending && /^#(track|chapter)-/.test(hash))
      document.getElementById(hash.slice(1).replace(/^track-/, "chapter-"))?.scrollIntoView?.();
  }, [hash, progress.isPending]);
  if (progress.isPending) return <Skeleton className="h-48" aria-label={mapCopy.loading} />;
  return (
    <div className="space-y-6">
      {progress.error && <ErrorView error={progress.error} retry={() => void progress.refetch()} />}
      {layout.lanes.map((lane) => (
        <section id={`chapter-${lane.id}`} key={lane.id} className="scroll-mt-24">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={`font-display text-xl font-bold ${inks[lane.tone]}`}>{lane.title}</h2>
            <span className="text-sm text-fg-muted">{mapCopy.progress(lane.read, lane.total)}</span>
          </div>
          <ol className="divide-y divide-border">
            {lane.blocks.map((b) => {
              const props = blockProps(b);
              const title = b.role === "boss" ? challengeTitle(b.title) : props.title;
              const cta = blockAction(b, rig.uuid);
              const content = (
                <>
                  <FlowShape state={b.state} />
                  <span className="min-w-0 flex-1">
                    <strong>{title}</strong>
                    {b.summary && (
                      <span className="block truncate text-sm text-fg-muted">{b.summary}</span>
                    )}
                  </span>
                  <span className="max-w-1/3 text-right text-sm">{props.stateLabel}</span>
                </>
              );
              const row = "flex items-center gap-3 rounded-lg px-2 py-3";
              return (
                <li key={b.id}>
                  {cta ? (
                    <Link
                      className={`${row} hover:bg-surface-sunken`}
                      aria-label={topicLabel(title, props.stateLabel.toLowerCase())}
                      to={cta.target}
                      viewTransition={viewTransition}
                    >
                      {content}
                    </Link>
                  ) : (
                    <div className={row}>{content}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
