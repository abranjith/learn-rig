import { useEffect, useRef } from "react";
import { Badge } from "../components/badge.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "../components/sheet.tsx";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

// ---------------------------------------------------------------------------------------------
// CitationMarker

export interface CitationMarkerLabels {
  readonly sourcesFor: (index: number) => string;
  readonly unsourced: string;
  readonly unsourcedHint: string;
}

export const DEFAULT_CITATION_LABELS: CitationMarkerLabels = {
  sourcesFor: (index) => `Sources for this step: ${index}`,
  unsourced: "unsourced",
  unsourcedHint: "This step cites no source (the rig allows uncited content).",
};

export interface CitationMarkerProps {
  /** The number shown, e.g. the beat's position. */
  readonly index: number;
  readonly sourceIds: readonly string[];
  /** Opens the sources panel at these ids. */
  readonly onActivate?: (sourceIds: readonly string[]) => void;
  /** The beat cites nothing (rigs with optional citations). */
  readonly unsourced?: boolean;
  readonly labels?: Partial<CitationMarkerLabels>;
}

/** A small superscript marker after a beat or bridge row, linking to its sources. */
export function CitationMarker({
  index,
  sourceIds,
  onActivate,
  unsourced = false,
  labels,
}: CitationMarkerProps) {
  const text = { ...DEFAULT_CITATION_LABELS, ...labels };
  if (unsourced || sourceIds.length === 0) {
    return (
      <span
        className="ml-1 align-super text-xs text-fg-muted italic"
        title={text.unsourcedHint}
        data-pattern="citation-marker"
        data-unsourced="true"
      >
        {text.unsourced}
      </span>
    );
  }
  return (
    <sup data-pattern="citation-marker">
      <button
        type="button"
        className="ml-0.5 rounded-sm px-0.5 text-xs font-medium text-accent underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        aria-label={text.sourcesFor(index)}
        onClick={() => onActivate?.(sourceIds)}
      >
        [{index}]
      </button>
    </sup>
  );
}

// ---------------------------------------------------------------------------------------------
// SourcesPanel

export type SourceKind = "web" | "mcp" | "local";

export interface SourceEntry {
  readonly id: string;
  readonly title: string;
  readonly kind: SourceKind;
  /** Section, path or tool, as recorded. */
  readonly location?: string;
  /** Rendered as a link only when it is an https URL. */
  readonly href?: string;
  /** When the runner read it (ISO date string or Date). */
  readonly fetchedAt: string | Date;
}

export interface SourcesPanelLabels {
  readonly title: string;
  readonly description: string;
  readonly kinds: Readonly<Record<SourceKind, string>>;
  readonly citedHere: string;
  readonly fetched: (date: string) => string;
  readonly empty: string;
}

export const DEFAULT_SOURCES_LABELS: SourcesPanelLabels = {
  title: "Sources",
  description: "Where this layer's claims come from, as the runner recorded them.",
  kinds: { web: "Web", mcp: "Documentation tools", local: "Local files" },
  citedHere: "cited here",
  fetched: (date) => `Read ${date}`,
  empty: "No sources recorded for this layer.",
};

const KIND_ORDER: readonly SourceKind[] = ["web", "mcp", "local"];

/** Only `https:` URLs become links (plan §6); anything else is shown as text. */
export function safeHttpsUrl(href: string | undefined): string | undefined {
  if (href === undefined) {
    return undefined;
  }
  try {
    const url = new URL(href);
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export interface SourcesPanelProps {
  readonly sources: readonly SourceEntry[];
  /** Source ids cited by the step the learner opened the panel from. */
  readonly highlighted?: readonly string[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCloseAutoFocus?: (event: Event) => void;
  /** Locale for dates; defaults to the browser's. */
  readonly locale?: string;
  readonly labels?: Partial<Omit<SourcesPanelLabels, "kinds">> & {
    readonly kinds?: Partial<Record<SourceKind, string>>;
  };
}

/** A side sheet listing a layer's sources by kind, with the cited ones marked. */
export function SourcesPanel({
  sources,
  highlighted = [],
  open,
  onOpenChange,
  onCloseAutoFocus,
  locale,
  labels,
}: SourcesPanelProps) {
  const text = {
    ...DEFAULT_SOURCES_LABELS,
    ...labels,
    kinds: { ...DEFAULT_SOURCES_LABELS.kinds, ...labels?.kinds },
  };
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const firstHighlighted = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (open) {
      firstHighlighted.current?.scrollIntoView({ block: "nearest" });
    }
  }, [open]);

  let firstAssigned = false;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="min-w-0 overflow-x-hidden overflow-y-auto"
        data-pattern="sources-panel"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <SheetHeader>
          <SheetTitle>{text.title}</SheetTitle>
          <SheetDescription>{text.description}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4 pb-4">
          {sources.length === 0 ? <p className="text-fg-muted">{text.empty}</p> : null}
          {KIND_ORDER.filter((kind) => sources.some((source) => source.kind === kind)).map(
            (kind) => (
              <section key={kind} className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-fg-muted">{text.kinds[kind]}</h3>
                <ul className="flex flex-col gap-2">
                  {sources
                    .filter((source) => source.kind === kind)
                    .map((source) => {
                      const cited = highlighted.includes(source.id);
                      const href = safeHttpsUrl(source.href);
                      const ref =
                        cited && !firstAssigned
                          ? (() => {
                              firstAssigned = true;
                              return firstHighlighted;
                            })()
                          : undefined;
                      const fetched = new Date(source.fetchedAt);
                      return (
                        <li
                          key={source.id}
                          ref={ref}
                          data-source={source.id}
                          data-cited={cited ? "true" : undefined}
                          className={cn(
                            "flex flex-col gap-1 rounded-md border p-3",
                            cited && "border-accent bg-accent-subtle",
                          )}
                        >
                          <span className="flex flex-wrap items-center gap-2 font-medium">
                            <Icon name="source" size="sm" />
                            {href === undefined ? (
                              <span className="min-w-0 wrap-anywhere">{source.title}</span>
                            ) : (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-w-0 wrap-anywhere text-accent underline underline-offset-2"
                              >
                                {source.title}
                                <Icon name="external-link" size="sm" className="ml-1 inline" />
                              </a>
                            )}
                            {cited ? <Badge tone="accent">{text.citedHere}</Badge> : null}
                          </span>
                          {source.location === undefined ? null : (
                            <span className="font-mono text-xs wrap-anywhere text-fg-muted">
                              {source.location}
                            </span>
                          )}
                          {href === undefined && source.href !== undefined ? (
                            <span className="font-mono text-xs wrap-anywhere text-fg-muted">
                              {source.href}
                            </span>
                          ) : null}
                          {Number.isNaN(fetched.getTime()) ? null : (
                            <span className="text-xs text-fg-muted">
                              {text.fetched(format.format(fetched))}
                            </span>
                          )}
                        </li>
                      );
                    })}
                </ul>
              </section>
            ),
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
