import { type ReactNode, useEffect, useState } from "react";
import { Icon } from "../icons/icon.tsx";
import type { IconName } from "../icons/registry.ts";
import type { HighlightTone } from "../tokens/registry.ts";

const tiles = {
  neutral: "bg-surface-sunken",
  yellow: "bg-hl-yellow-soft",
  mint: "bg-hl-mint-soft",
  coral: "bg-hl-coral-soft",
  sky: "bg-hl-sky-soft",
  lilac: "bg-hl-lilac-soft",
};
/**
 * One section of a page's appendix: a `<details>` with an icon tile, title and one-line hint.
 * Sections sharing a `name` open one at a time. `id` lets deep links find and open it. A `lazy`
 * section makes its content when it first opens.
 */
export function AppendixSection({
  id,
  icon,
  tone,
  title,
  hint,
  name,
  children,
  defaultOpen = false,
  lazy = false,
}: {
  id?: string;
  icon: IconName;
  tone: HighlightTone | "neutral";
  title: string;
  hint: string;
  name?: string;
  children: ReactNode;
  /** Opens the section, also when this becomes true later. */
  defaultOpen?: boolean;
  lazy?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [used, setUsed] = useState(defaultOpen);
  useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);
  useEffect(() => {
    if (open) setUsed(true);
  }, [open]);
  return (
    <details
      id={id}
      className="lr-appendix group rounded-xl border border-border bg-surface p-4"
      name={name}
      open={open}
      onToggle={(e) => {
        if (e.target === e.currentTarget) setOpen(e.currentTarget.open);
      }}
    >
      <summary className="flex cursor-pointer list-none items-center gap-3">
        <span className={`rounded-lg p-2 ${tiles[tone]}`}>
          <Icon name={icon} />
        </span>
        <span className="min-w-0 flex-1">
          <strong className="block">{title}</strong>
          <span className="text-sm text-fg-muted">{hint}</span>
        </span>
        <Icon name="chevron-right" className="motion-base group-open:rotate-90" />
      </summary>
      {(used || !lazy) && <div className="pt-4">{children}</div>}
    </details>
  );
}
