import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "../components/badge.tsx";
import { Icon } from "../icons/icon.tsx";
import type { IconName } from "../icons/registry.ts";

export type ChangeTone = "new" | "changed" | "renamed" | "moved" | "deeper" | "removed";

export interface ChangeStatus {
  tone: ChangeTone;
  /** The state in words; the colour and icon only repeat it. */
  label: string;
}

export const CHANGE_STATUS_STYLE: Readonly<
  Record<ChangeTone, { readonly icon: IconName; readonly tone: BadgeTone }>
> = {
  new: { icon: "add", tone: "mint" },
  changed: { icon: "info", tone: "sky" },
  renamed: { icon: "reset", tone: "yellow" },
  moved: { icon: "arrow-right", tone: "lilac" },
  deeper: { icon: "depth", tone: "sky" },
  removed: { icon: "close", tone: "coral" },
};

function StatusChip({ status }: { status: ChangeStatus }) {
  const { icon, tone } = CHANGE_STATUS_STYLE[status.tone];
  return (
    <Badge tone={tone}>
      <Icon name={icon} size="sm" />
      {status.label}
    </Badge>
  );
}

/** What would change in a course, by chapter. Its children are `ChangeGroup`s. */
export function ChangeList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul
      aria-label={label}
      className="divide-y divide-border rounded-lg border border-border bg-surface"
    >
      {children}
    </ul>
  );
}

/** One chapter: closed until somebody opens it, with its size in words next to the title. */
export function ChangeGroup({
  title,
  summary,
  status,
  count,
  defaultOpen = false,
  actions,
  children,
}: {
  title: string;
  summary?: ReactNode;
  status?: ChangeStatus | undefined;
  /** How much is inside, in words, such as "3 topics". */
  count: string;
  defaultOpen?: boolean;
  /** Controls for the whole group. They stay outside the summary, which is itself a control. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-start gap-2 p-3">
      <details className="group min-w-0 flex-1 basis-64" open={defaultOpen}>
        <summary className="flex cursor-pointer list-none items-start gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Icon
            name="chevron-right"
            size="sm"
            className="mt-1 shrink-0 text-fg-muted group-open:rotate-90"
          />
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="min-w-0 break-words font-semibold">{title}</h3>
            {status && <StatusChip status={status} />}
            <span className="text-sm text-fg-muted">{count}</span>
          </span>
        </summary>
        <div className="space-y-2 pt-2 pl-6">
          {summary && <div className="break-words text-sm text-fg-muted">{summary}</div>}
          <ul className="divide-y divide-border">{children}</ul>
        </div>
      </details>
      {actions}
    </li>
  );
}

/** One thing that changes, such as a topic. `children` holds sources and controls. */
export function ChangeItem({
  title,
  status,
  detail,
  children,
}: {
  title: string;
  status?: ChangeStatus | undefined;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="space-y-1 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 break-words">{title}</span>
        {status && <StatusChip status={status} />}
      </div>
      {detail && <div className="break-words text-sm text-fg-muted">{detail}</div>}
      {children && <div className="space-y-2 pt-1">{children}</div>}
    </li>
  );
}
