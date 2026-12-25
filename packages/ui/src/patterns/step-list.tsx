import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "../icons/icon.tsx";
import type { IconName } from "../icons/registry.ts";
import { cn } from "../lib/cn.ts";

export type StepState =
  | "waiting"
  | "current"
  | "done"
  | "attention"
  | "failed"
  | "stopped"
  | "skipped";

export interface StepListItem {
  readonly id: string;
  readonly label: string;
  readonly state: StepState;
  /** One short line, such as "2 of 5 chapters · 3m 05s". */
  readonly detail?: ReactNode;
  /** What the step shows when it is open. Without it the row can't be opened. */
  readonly body?: ReactNode;
  /** Opens the step, now or when this becomes true. The learner can still close it. */
  readonly open?: boolean | undefined;
}

export const DEFAULT_STEP_LIST_LABELS: Readonly<Record<StepState, string>> = {
  waiting: "Waiting",
  current: "In progress",
  done: "Done",
  attention: "Needs attention",
  failed: "Failed",
  stopped: "Stopped",
  skipped: "Skipped",
};

const STYLES: Readonly<Record<StepState, { icon: IconName; className: string }>> = {
  waiting: { icon: "circle", className: "text-fg-muted" },
  current: { icon: "loading", className: "animate-spin-token text-accent" },
  done: { icon: "success", className: "text-success" },
  attention: { icon: "warning", className: "text-warning" },
  failed: { icon: "danger", className: "text-danger" },
  stopped: { icon: "close", className: "text-fg-muted" },
  skipped: { icon: "circle", className: "text-fg-muted" },
};

function StepRow({ step, word }: { step: StepListItem; word: string }) {
  const { label, state, detail, body } = step;
  const { icon, className } = STYLES[state];
  return (
    <>
      <Icon name={icon} size="sm" className={cn("mt-1 shrink-0", className)} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className={cn("wrap-anywhere", state === "current" && "font-semibold")}>
            {label}
          </span>{" "}
          <span className="text-sm text-fg-muted">{word}</span>
        </span>
        {detail && (
          <>
            {" "}
            <span className="block text-sm text-fg-muted tabular-nums wrap-anywhere">{detail}</span>
          </>
        )}
      </span>
      {body && (
        <Icon
          name="chevron-right"
          size="sm"
          className="motion-base mt-1 shrink-0 text-fg-muted group-open/step:rotate-90"
        />
      )}
    </>
  );
}

function OpenableStep({
  step,
  word,
  onOpenChange,
}: {
  step: StepListItem;
  word: string;
  onOpenChange: ((id: string, open: boolean) => void) | undefined;
}) {
  const [open, setOpen] = useState(step.open === true);
  // The body is made when it is first needed: it may have to load something.
  const [used, setUsed] = useState(open);
  const touched = useRef(false);
  useEffect(() => {
    if (step.open !== undefined && !touched.current) setOpen(step.open);
  }, [step.open]);
  useEffect(() => {
    if (open) setUsed(true);
  }, [open]);
  return (
    <details
      className="lr-appendix group/step"
      open={open}
      onToggle={(event) => {
        if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
      }}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a summary is a control, and the browser turns its keys into clicks. */}
      <summary
        className="flex min-h-11 cursor-pointer list-none items-start gap-3 p-3"
        onClick={() => {
          touched.current = true;
          onOpenChange?.(step.id, !open);
        }}
      >
        <StepRow step={step} word={word} />
      </summary>
      {used && <div className="space-y-3 px-3 pb-4 sm:pl-10">{step.body}</div>}
    </details>
  );
}

/**
 * The steps of a task, in order, each with its state in words. A step with a `body` opens. It
 * isn't a live region: the page that uses it decides what to announce.
 */
export function StepList({
  steps,
  label,
  labels,
  onOpenChange,
}: {
  steps: readonly StepListItem[];
  /** Names the list. */
  label: string;
  labels?: Partial<Record<StepState, string>> | undefined;
  /** Called when the learner opens or closes a step, not when `open` does. */
  onOpenChange?: ((id: string, open: boolean) => void) | undefined;
}) {
  const words = { ...DEFAULT_STEP_LIST_LABELS, ...labels };
  return (
    <ol aria-label={label} className="divide-y divide-border rounded-md border border-border">
      {steps.map((step) => (
        <li key={step.id} aria-current={step.state === "current" ? "step" : undefined}>
          {step.body ? (
            <OpenableStep step={step} word={words[step.state]} onOpenChange={onOpenChange} />
          ) : (
            <div className="flex min-h-11 items-start gap-3 p-3">
              <StepRow step={step} word={words[step.state]} />
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
