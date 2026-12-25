import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";
import { Kbd } from "./kbd.tsx";

export interface SearchFieldProps {
  /** The visible text, such as "Search lessons, topics and pages"; also the accessible name. */
  readonly label: string;
  /** The shortcut shown at the end, such as "Ctrl K". */
  readonly shortcut?: string;
  readonly onOpen: () => void;
  readonly className?: string;
}

/**
 * A button that looks like a 48 px search field and opens search. In a container narrower than
 * 272 px it shrinks to a square icon button (a container query, so the header decides, not the
 * viewport). The text stays in the accessible name either way, so the name always contains the
 * visible text (WCAG 2.5.3, label in name).
 */
export function SearchField({ label, shortcut, onOpen, className }: SearchFieldProps) {
  return (
    <div className={cn("@container w-full", className)}>
      <button
        type="button"
        data-slot="search-field"
        aria-haspopup="dialog"
        onClick={onOpen}
        className="ml-auto flex size-11 items-center justify-center gap-3 rounded-lg border border-border-strong bg-surface text-fg-muted motion-fast transition-colors outline-none hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-ring @[272px]:mx-0 @[272px]:h-12 @[272px]:w-full @[272px]:justify-start @[272px]:px-4"
      >
        <Icon name="search" />
        <span className="sr-only @[272px]:not-sr-only @[272px]:flex-1 @[272px]:truncate @[272px]:text-left @[272px]:text-[15px]">
          {label}
        </span>
        {shortcut && (
          <Kbd aria-hidden="true" className="hidden @[272px]:inline-flex">
            {shortcut}
          </Kbd>
        )}
      </button>
    </div>
  );
}
