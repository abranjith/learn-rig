import type { ReactElement } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../components/tooltip.tsx";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

export interface DepthSwitcherOption {
  readonly id: string;
  readonly label: string;
  readonly written: boolean;
  readonly current: boolean;
}

export interface DepthSwitcherLinkProps {
  readonly className: string;
  readonly "aria-current": "page" | undefined;
  readonly children: string;
}

export interface DepthSwitcherProps {
  /** The navigation's accessible name and visible caption, e.g. "Depth". */
  readonly label: string;
  readonly options: readonly DepthSwitcherOption[];
  /** Renders a written depth as a link (the shell passes its router link). */
  readonly renderLink: (option: DepthSwitcherOption, props: DepthSwitcherLinkProps) => ReactElement;
  /** Shown for a depth that isn't written yet. */
  readonly unwrittenHint: string;
}

const segment =
  "inline-flex min-h-9 items-center rounded-md px-3 py-1.5 text-sm no-underline motion-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/**
 * Switches between a topic's depths with the course's own labels. Written depths are links, the
 * current one is ink, and unwritten ones explain why they can't be opened.
 */
export function DepthSwitcher({ label, options, renderLink, unwrittenHint }: DepthSwitcherProps) {
  if (options.length < 2) return null;
  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center gap-3 text-sm text-fg-muted"
      data-pattern="depth-switcher"
    >
      <span aria-hidden="true" className="inline-flex items-center gap-1.5">
        <Icon name="depth" size="sm" />
        {label}
      </span>
      <ul className="m-0 flex list-none flex-wrap gap-0.5 rounded-lg bg-surface p-0.5">
        {options.map((option) => (
          <li key={option.id}>
            {option.written ? (
              renderLink(option, {
                className: cn(
                  segment,
                  option.current
                    ? "bg-primary font-semibold text-primary-fg"
                    : "text-fg-muted hover:bg-surface-sunken hover:text-fg",
                ),
                "aria-current": option.current ? "page" : undefined,
                children: option.label,
              })
            ) : (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      data-state="unwritten"
                      // biome-ignore lint/a11y/noNoninteractiveTabindex: the hint must be reachable by keyboard.
                      tabIndex={0}
                      className={cn(segment, "cursor-not-allowed text-fg-muted")}
                    >
                      {option.label}
                      <span className="sr-only">. {unwrittenHint}</span>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{unwrittenHint}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
