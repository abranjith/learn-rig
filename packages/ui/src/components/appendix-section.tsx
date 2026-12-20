import { type ReactNode, useState } from "react";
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
export function AppendixSection({
  icon,
  tone,
  title,
  hint,
  name,
  children,
  defaultOpen = false,
}: {
  icon: IconName;
  tone: HighlightTone | "neutral";
  title: string;
  hint: string;
  name?: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      className="lr-appendix group rounded-xl border border-border bg-surface p-4"
      name={name}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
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
      <div className="pt-4">{children}</div>
    </details>
  );
}
