import type { ReactNode } from "react";
import { Icon } from "../icons/icon.tsx";
import type { IconName } from "../icons/registry.ts";
import { cn } from "../lib/cn.ts";

export type StageState = "waiting" | "current" | "done" | "attention" | "stopped";

export interface StageListItem {
  id: string;
  label: string;
  state: StageState;
  detail?: ReactNode;
}

export const DEFAULT_STAGE_LIST_LABELS: Readonly<Record<StageState, string>> = {
  waiting: "Waiting",
  current: "In progress",
  done: "Done",
  attention: "Needs attention",
  stopped: "Stopped",
};

const STYLES: Readonly<Record<StageState, { icon: IconName; className: string }>> = {
  waiting: { icon: "circle", className: "text-fg-muted" },
  current: { icon: "loading", className: "animate-spin-token text-accent" },
  done: { icon: "success", className: "text-success" },
  attention: { icon: "warning", className: "text-warning" },
  stopped: { icon: "close", className: "text-fg-muted" },
};

/**
 * The stages of one longer task, in order, each with its state in words. It isn't a live region:
 * the page that uses it decides what to announce.
 */
export function StageList({
  stages,
  label,
  labels,
}: {
  stages: readonly StageListItem[];
  /** Names the list. */
  label: string;
  labels?: Partial<Record<StageState, string>>;
}) {
  const words = { ...DEFAULT_STAGE_LIST_LABELS, ...labels };
  return (
    <ol aria-label={label} className="divide-y divide-border rounded-md border border-border">
      {stages.map(({ id, label: name, state, detail }) => {
        const { icon, className } = STYLES[state];
        return (
          <li
            key={id}
            aria-current={state === "current" ? "step" : undefined}
            className="flex items-start gap-3 p-3"
          >
            <Icon name={icon} size="sm" className={cn("mt-1 shrink-0", className)} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span className={cn("break-words", state === "current" && "font-semibold")}>
                  {name}
                </span>
                <span className="text-sm text-fg-muted">{words[state]}</span>
              </div>
              {detail && <div className="break-words text-sm text-fg-muted">{detail}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
