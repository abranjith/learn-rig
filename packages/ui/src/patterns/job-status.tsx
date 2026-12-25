import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "../components/badge.tsx";
import { Progress } from "../components/progress.tsx";
import { Icon } from "../icons/icon.tsx";
import type { IconName } from "../icons/registry.ts";
import { cn } from "../lib/cn.ts";

/** Matches the data model's `job.status`. */
export type JobRunStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "interrupted";

/** Matches the data model's `job.decision`. */
export type JobDecision = "pending" | "kept" | "reverted";

export const JOB_STATUS_STYLE: Readonly<
  Record<JobRunStatus, { readonly tone: BadgeTone; readonly icon: IconName }>
> = {
  queued: { tone: "neutral", icon: "jobs" },
  running: { tone: "info", icon: "loading" },
  succeeded: { tone: "success", icon: "success" },
  failed: { tone: "danger", icon: "danger" },
  cancelled: { tone: "neutral", icon: "close" },
  interrupted: { tone: "warning", icon: "warning" },
};

export interface JobStatusLabels {
  readonly status: Readonly<Record<JobRunStatus, string>>;
  readonly decision: Readonly<Record<JobDecision, string>>;
  readonly progress: (done: number, total: number) => string;
  readonly runningFor: (duration: string) => string;
  readonly took: (duration: string) => string;
}

export const DEFAULT_JOB_STATUS_LABELS: JobStatusLabels = {
  status: {
    queued: "Queued",
    running: "Running",
    succeeded: "Done",
    failed: "Failed",
    cancelled: "Stopped",
    interrupted: "Interrupted",
  },
  decision: {
    pending: "Review changes: Keep or Undo",
    kept: "Changes kept",
    reverted: "Changes undone",
  },
  progress: (done, total) => `${done} of ${total} done`,
  runningFor: (duration) => `Running for ${duration}`,
  took: (duration) => `Took ${duration}`,
};

/**
 * Formats a duration in milliseconds as "1h 02m", "3m 05s" or "42s". Negative and non-finite
 * values format as "0s".
 */
export function formatDuration(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  if (hours > 0) {
    return `${hours}h ${pad(minutes)}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${pad(seconds)}s`;
  }
  return `${seconds}s`;
}

const RELATIVE_UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
  ["second", 1000],
];

/** "5 minutes ago" for `then` relative to `now`, with `Intl.RelativeTimeFormat`. */
export function formatRelative(then: Date, now: Date, locale?: string): string {
  const diff = then.getTime() - now.getTime();
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(diff) >= size || unit === "second") {
      return format.format(Math.trunc(diff / size), unit);
    }
  }
  return format.format(0, "second");
}

function toDate(value: Date | string | number | undefined): Date | undefined {
  if (value === undefined) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export interface JobStatusProps {
  /** The op being run, shown as the job's name. */
  readonly op: ReactNode;
  readonly status: JobRunStatus;
  readonly progress?: { readonly done: number; readonly total: number } | undefined;
  readonly startedAt?: Date | string | number | undefined;
  readonly endedAt?: Date | string | number | undefined;
  /** The current time, injected for deterministic rendering; defaults to the clock. */
  readonly now?: Date | string | number | undefined;
  readonly decision?: JobDecision | undefined;
  readonly message?: ReactNode;
  /** Where the caller places Keep and Revert. */
  readonly actions?: ReactNode;
  readonly locale?: string | undefined;
  readonly labels?: Partial<Omit<JobStatusLabels, "status" | "decision">> & {
    readonly status?: Partial<Record<JobRunStatus, string>>;
    readonly decision?: Partial<Record<JobDecision, string>>;
  };
  readonly className?: string;
}

/** A runner job's status, progress, timing and change decision. Announced as a live status. */
export function JobStatus({
  op,
  status,
  progress,
  startedAt,
  endedAt,
  now,
  decision,
  message,
  actions,
  locale,
  labels,
  className,
}: JobStatusProps) {
  const text = {
    ...DEFAULT_JOB_STATUS_LABELS,
    ...labels,
    status: { ...DEFAULT_JOB_STATUS_LABELS.status, ...labels?.status },
    decision: { ...DEFAULT_JOB_STATUS_LABELS.decision, ...labels?.decision },
  };
  const style = JOB_STATUS_STYLE[status];
  const started = toDate(startedAt);
  const ended = toDate(endedAt);
  const current = toDate(now) ?? new Date();
  const running = status === "running";

  let timing: string | undefined;
  if (started !== undefined) {
    if (ended !== undefined) {
      timing = `${text.took(formatDuration(ended.getTime() - started.getTime()))} · ${formatRelative(ended, current, locale)}`;
    } else if (running) {
      timing = text.runningFor(formatDuration(current.getTime() - started.getTime()));
    }
  }

  const total = progress === undefined ? 0 : Math.max(0, progress.total);
  const done = progress === undefined ? 0 : Math.min(Math.max(0, progress.done), total);
  const showProgress = running && progress !== undefined && total > 0;

  return (
    <div
      role="status"
      className={cn("flex flex-col gap-2 rounded-lg border bg-surface p-4 text-fg", className)}
      data-pattern="job-status"
      data-status={status}
      data-decision={decision}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{op}</span>
        <Badge tone={style.tone}>
          <Icon name={style.icon} size="sm" className={running ? "animate-spin-token" : ""} />
          {text.status[status]}
        </Badge>
      </div>
      {showProgress ? (
        <div className="flex flex-col gap-1">
          <Progress value={done} max={total} aria-label={text.progress(done, total)} />
          <span className="text-xs text-fg-muted">{text.progress(done, total)}</span>
        </div>
      ) : null}
      {timing === undefined ? null : (
        // It changes all the time, so it isn't announced.
        <span className="text-xs text-fg-muted tabular-nums" data-part="timing" aria-live="off">
          {timing}
        </span>
      )}
      {message === undefined ? null : <div className="text-sm text-fg-muted">{message}</div>}
      {decision === undefined ? null : (
        <span className="inline-flex items-center gap-1.5 text-sm font-medium" data-part="decision">
          <Icon
            name={decision === "pending" ? "review" : decision === "kept" ? "keep" : "revert"}
            size="sm"
            className={decision === "pending" ? "text-warning" : "text-fg-muted"}
          />
          {text.decision[decision]}
        </span>
      )}
      {actions === undefined ? null : <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
