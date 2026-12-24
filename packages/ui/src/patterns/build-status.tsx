import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "../components/badge.tsx";
import { Progress } from "../components/progress.tsx";
import { Icon } from "../icons/icon.tsx";
import type { IconName } from "../icons/registry.ts";
import { cn } from "../lib/cn.ts";

export type BuildRunState = "running" | "waiting" | "paused" | "stopped" | "finished";

export const BUILD_STATE_STYLE: Readonly<
  Record<BuildRunState, { readonly tone: BadgeTone; readonly icon: IconName }>
> = {
  running: { tone: "info", icon: "generate" },
  waiting: { tone: "neutral", icon: "history" },
  paused: { tone: "yellow", icon: "pause" },
  stopped: { tone: "warning", icon: "warning" },
  finished: { tone: "success", icon: "success" },
};

export interface BuildStatusLabels {
  readonly state: Readonly<Record<BuildRunState, string>>;
}

export const DEFAULT_BUILD_STATUS_LABELS: BuildStatusLabels = {
  state: {
    running: "Running",
    waiting: "Waiting",
    paused: "Paused",
    stopped: "Stopped",
    finished: "Finished",
  },
};

/** A build's state as the one badge of its item. Nothing moves, however long a build runs. */
export function BuildStateBadge({
  state,
  labels = DEFAULT_BUILD_STATUS_LABELS,
}: {
  readonly state: BuildRunState;
  readonly labels?: BuildStatusLabels;
}) {
  const { tone, icon } = BUILD_STATE_STYLE[state];
  return (
    <Badge tone={tone}>
      <Icon name={icon} size="sm" />
      {labels.state[state]}
    </Badge>
  );
}

export interface BuildStatusProps {
  readonly state: BuildRunState;
  readonly heading: ReactNode;
  readonly progress?:
    | {
        readonly done: number;
        readonly total: number;
        /** Names the bar too. */
        readonly text: string;
        /** A second line, for a part that the bar doesn't count. */
        readonly detail?: string | undefined;
      }
    | undefined;
  /** One line on what is happening now. */
  readonly now?: ReactNode;
  readonly timeLeft?: ReactNode;
  /** Why the build is in this state, or what the learner can do about it. */
  readonly hint?: ReactNode;
  readonly problems?:
    | {
        readonly title: string;
        readonly items: readonly {
          readonly id: string;
          readonly label: ReactNode;
          readonly reason: string;
        }[];
        readonly more?: string | undefined;
      }
    | undefined;
  /** Switches. */
  readonly controls?: ReactNode;
  /** Buttons, the most important one first. */
  readonly actions?: ReactNode;
  readonly labels?: BuildStatusLabels;
  readonly className?: string;
}

/**
 * How a course build is doing. Only the heading and the state are a live region: a change of
 * state is announced, and progress is not.
 */
export function BuildStatus({
  state,
  heading,
  progress,
  now,
  timeLeft,
  hint,
  problems,
  controls,
  actions,
  labels,
  className,
}: BuildStatusProps) {
  const total = Math.max(0, progress?.total ?? 0);
  return (
    <section
      data-pattern="build-status"
      data-state={state}
      className={cn("flex flex-col gap-3 rounded-xl border bg-surface p-5 text-fg", className)}
    >
      <div role="status" className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl font-bold text-balance">{heading}</h2>
        <BuildStateBadge state={state} {...(labels ? { labels } : {})} />
      </div>
      {progress && (
        <div className="flex flex-col gap-1.5">
          {total > 0 && (
            <Progress
              value={Math.min(Math.max(0, progress.done), total)}
              max={total}
              aria-label={progress.text}
            />
          )}
          <p className="text-sm tabular-nums">{progress.text}</p>
          {progress.detail && <p className="text-sm tabular-nums">{progress.detail}</p>}
        </div>
      )}
      {now}
      {timeLeft && <p className="text-sm text-fg-muted">{timeLeft}</p>}
      {hint && <p className="max-w-prose">{hint}</p>}
      {problems && problems.items.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">{problems.title}</h3>
          <ul className="divide-y divide-border rounded-md border border-border">
            {problems.items.map(({ id, label, reason }) => (
              <li key={id} className="px-3 py-2 text-sm">
                <span className="font-medium">{label}</span>
                <span className="block text-fg-muted">{reason}</span>
              </li>
            ))}
          </ul>
          {problems.more && <p className="text-sm text-fg-muted">{problems.more}</p>}
        </div>
      )}
      {controls && <div className="flex flex-col gap-2">{controls}</div>}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </section>
  );
}
