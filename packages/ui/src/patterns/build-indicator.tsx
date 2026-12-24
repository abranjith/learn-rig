import {
  type ComponentProps,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

export type BuildIndicatorState = "running" | "waiting" | "paused" | "several";

export type BuildIndicatorProps = Omit<ComponentProps<"a">, "aria-label"> & {
  readonly state: BuildIndicatorState;
  /** Short visible text. Hidden in a narrow container; the name stays. */
  readonly text: ReactNode;
  /** The whole message, for screen readers. */
  readonly label: string;
  /** From 0 to 1, while one build runs. */
  readonly value?: number;
  /** Render into the single child element (a router link) instead of an anchor. */
  readonly asChild?: boolean;
};

const pill =
  "inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-full border border-border bg-surface px-2.5 text-sm font-semibold text-fg no-underline outline-none motion-fast transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-ring @3xl:pr-3";

const ICONS = { waiting: "history", paused: "pause", several: "jobs" } as const;

/** A ring that shows how much is done. It never moves by itself. */
function Ring({ value }: { value: number }) {
  const done = Math.max(0, Math.min(1, value || 0)) * 100;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      strokeWidth="3"
      className="size-5 shrink-0 -rotate-90"
    >
      <circle cx="10" cy="10" r="8" stroke="var(--lr-border-strong)" />
      {done > 0 && (
        <circle
          cx="10"
          cy="10"
          r="8"
          pathLength="100"
          stroke="var(--lr-accent)"
          strokeDasharray={`${done} 100`}
        />
      )}
    </svg>
  );
}

/** The header's link to what is being built. An icon and text carry the state, not colour. */
export function BuildIndicator({
  state,
  text,
  label,
  value = 0,
  asChild = false,
  className,
  children,
  ...props
}: BuildIndicatorProps) {
  const body = (
    <>
      {state === "running" ? <Ring value={value} /> : <Icon name={ICONS[state]} />}
      <span aria-hidden="true" className="hidden whitespace-nowrap tabular-nums @3xl:inline">
        {text}
      </span>
    </>
  );
  const shared = {
    ...props,
    "aria-label": label,
    "data-pattern": "build-indicator",
    "data-state": state,
  };
  if (asChild && isValidElement(children)) {
    const child = children as ReactElement<{ className?: string }>;
    return cloneElement(
      child,
      { ...shared, className: cn(pill, className, child.props.className) } as Partial<{
        className?: string;
      }>,
      body,
    );
  }
  return (
    <a {...shared} className={cn(pill, className)}>
      {body}
    </a>
  );
}
