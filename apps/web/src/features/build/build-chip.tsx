import { BuildIndicator, IconButton } from "@learn-rig/ui";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { useActiveBuilds, useDismissBuild } from "../../api/queries.js";
import { buildCopy } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";

/** What is being built, on every page. Nothing while there is nothing to say. */
export function BuildChip({ className = "" }: { className?: string }) {
  const { data, isError } = useActiveBuilds();
  const hide = useDismissBuild();
  const [build, ...others] = isError ? [] : (data ?? []);
  if (!build) return null;
  const slot = (children: ReactNode) => (
    <div data-slot="build-chip" className={`flex items-center ${className}`}>
      {children}
    </div>
  );
  if (others.length > 0) {
    const count = others.length + 1;
    return slot(
      <BuildIndicator
        asChild
        state="several"
        text={buildCopy.chipMany(count)}
        label={buildCopy.chipManyName(count)}
      >
        <Link to={paths.activity()} />
      </BuildIndicator>,
    );
  }
  const { id, rig, title, state } = build;
  const lessons = build.progress?.lessons ?? { done: 0, total: 0 };
  const content =
    state === "waiting"
      ? { state, text: buildCopy.state.waiting, label: buildCopy.chipWaitingName(title) }
      : state === "paused"
        ? { state, text: buildCopy.state.paused, label: buildCopy.chipPausedName(title) }
        : {
            state: "running" as const,
            text: buildCopy.chipProgress(lessons.done, lessons.total),
            label: buildCopy.chipRunningName(title, lessons.done, lessons.total),
            value: lessons.total > 0 ? lessons.done / lessons.total : 0,
          };
  return slot(
    <>
      <BuildIndicator asChild {...content}>
        <Link to={paths.course(rig)} />
      </BuildIndicator>
      {state === "paused" && (
        <IconButton
          icon="close"
          label={buildCopy.hidePaused(title)}
          disabled={hide.isPending}
          onClick={() => hide.mutate({ id })}
        />
      )}
    </>,
  );
}
