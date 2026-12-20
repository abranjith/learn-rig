import { type CSSProperties, useId, useRef, useState } from "react";
import { Button } from "../components/button.tsx";
import { IconButton } from "../components/icon-button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../components/popover.tsx";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";
import { type SourceEntry, type SourceKind, safeHttpsUrl } from "./sources-panel.tsx";

export interface NumberedSourceEntry {
  /** The source's position in the lesson's source list, shown as its number. */
  readonly number: number;
  readonly entry: SourceEntry;
}

export interface SourceListLabels {
  readonly kinds: Readonly<Record<SourceKind, string>>;
  readonly read: (date: string) => string;
}

export interface SourcePopoverLabels extends SourceListLabels {
  /** The trigger's name for one source, e.g. "Source 2: How it works". */
  readonly sourceFor: (number: number, title: string) => string;
  /** The trigger's name for several sources, e.g. "Sources for step 3". */
  readonly sourcesForStep: (step: number) => string;
  readonly showAll: string;
}

export const DEFAULT_SOURCE_POPOVER_LABELS: SourcePopoverLabels = {
  kinds: { web: "Web page", mcp: "Tool", local: "Your files" },
  read: (date) => `Read ${date}`,
  sourceFor: (number, title) => `Source ${number}: ${title}`,
  sourcesForStep: (step) => `Sources for step ${step}`,
  showAll: "See all sources",
};

/** A numbered list of sources: title (a link only for https), kind, location and read date. */
export function SourceList({
  sources,
  labels,
  locale,
  className,
}: {
  readonly sources: readonly NumberedSourceEntry[];
  readonly labels?: Partial<SourceListLabels> | undefined;
  readonly locale?: string | undefined;
  readonly className?: string | undefined;
}) {
  const text = {
    ...DEFAULT_SOURCE_POPOVER_LABELS,
    ...labels,
    kinds: { ...DEFAULT_SOURCE_POPOVER_LABELS.kinds, ...labels?.kinds },
  };
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  return (
    <ol
      className={cn("m-0 flex list-none flex-col gap-3 p-0", className)}
      data-pattern="source-list"
    >
      {sources.map(({ number, entry }) => {
        const href = safeHttpsUrl(entry.href);
        const read = new Date(entry.fetchedAt);
        const details = [
          text.kinds[entry.kind],
          entry.location,
          Number.isNaN(read.getTime()) ? undefined : text.read(format.format(read)),
        ].filter(Boolean);
        return (
          <li key={entry.id} className="flex min-w-0 gap-3" data-source={entry.id}>
            <span
              aria-hidden="true"
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm bg-surface-sunken text-xs font-semibold text-fg-muted"
            >
              {number}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              {href === undefined ? (
                <span className="font-medium wrap-anywhere">{entry.title}</span>
              ) : (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium wrap-anywhere text-accent underline underline-offset-2"
                >
                  {entry.title}
                  <Icon name="external-link" size="sm" className="ml-1 inline" />
                </a>
              )}
              <span className="text-sm wrap-anywhere text-fg-muted">{details.join(" · ")}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export interface SourcePopoverProps {
  /** The step's number, used in the trigger's name when it cites several sources. */
  readonly stepNumber: number;
  readonly sources: readonly NumberedSourceEntry[];
  /** Opens the lesson's full source list. */
  readonly onShowAll?: (() => void) | undefined;
  readonly labels?: Partial<SourcePopoverLabels> | undefined;
  readonly locale?: string | undefined;
  /** Stories and tests only: use the fallback even where the platform supports anchoring. */
  readonly forceFallback?: boolean;
}

/** Popovers anchored with CSS where the browser supports both; Radix positions the rest. */
export function supportsAnchoredPopover(): boolean {
  return (
    typeof HTMLElement !== "undefined" &&
    typeof HTMLElement.prototype.togglePopover === "function" &&
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("anchor-name: --a")
  );
}

/**
 * A step's source icon and its card. Where the platform allows it the card is a native
 * `popover` anchored to the icon (light dismiss, Escape and focus return come from the browser);
 * elsewhere the Radix popover shows the same card.
 */
export function SourcePopover({
  stepNumber,
  sources,
  onShowAll,
  labels,
  locale,
  forceFallback = false,
}: SourcePopoverProps) {
  const text = {
    ...DEFAULT_SOURCE_POPOVER_LABELS,
    ...labels,
    kinds: { ...DEFAULT_SOURCE_POPOVER_LABELS.kinds, ...labels?.kinds },
  };
  const id = useId();
  const [native] = useState(() => !forceFallback && supportsAnchoredPopover());
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  if (sources.length === 0) return null;
  const first = sources[0];
  const name =
    sources.length === 1 && first
      ? text.sourceFor(first.number, first.entry.title)
      : text.sourcesForStep(stepNumber);
  const cardId = `source-card-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const headingId = `${cardId}-title`;
  const showAll = () => {
    if (native) card.current?.hidePopover?.();
    else setOpen(false);
    onShowAll?.();
  };
  const content = (
    <div className="flex flex-col gap-3">
      <p id={headingId} className="m-0 text-sm font-semibold text-fg-muted">
        {name}
      </p>
      <SourceList sources={sources} labels={text} locale={locale} />
      {onShowAll && (
        <Button variant="link" size="sm" className="self-start px-0" onClick={showAll}>
          {text.showAll}
        </Button>
      )}
    </div>
  );
  const trigger = (props: Record<string, unknown> = {}) => (
    <IconButton
      icon="source"
      size="sm"
      label={name}
      className="lr-source-trigger"
      data-pattern="source-popover"
      {...props}
    />
  );

  if (native) {
    return (
      <span className="contents" style={{ "--lr-anchor": `--${cardId}` } as CSSProperties}>
        {trigger({ popoverTarget: cardId })}
        <div
          ref={card}
          id={cardId}
          popover="auto"
          role="dialog"
          aria-labelledby={headingId}
          className="lr-source-card w-80 max-w-[calc(100vw-2rem)] rounded-md border bg-surface-raised p-4 text-fg shadow-md"
        >
          {content}
        </div>
      </span>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger()}</PopoverTrigger>
      <PopoverContent
        role="dialog"
        aria-labelledby={headingId}
        align="end"
        className="w-80 max-w-[calc(100vw-2rem)]"
      >
        {content}
      </PopoverContent>
    </Popover>
  );
}
