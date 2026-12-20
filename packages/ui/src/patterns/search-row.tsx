import { cn } from "../lib/cn.ts";
import type { HighlightTone } from "../tokens/registry.ts";
import { Snippet, type SnippetProps } from "./snippet.tsx";

/** Ink on its own soft tint: a tested contrast pair in both themes. */
const TILE_TONES = {
  yellow: "bg-hl-yellow-soft text-hl-yellow-ink",
  mint: "bg-hl-mint-soft text-hl-mint-ink",
  coral: "bg-hl-coral-soft text-hl-coral-ink",
  lilac: "bg-hl-lilac-soft text-hl-lilac-ink",
  sky: "bg-hl-sky-soft text-hl-sky-ink",
} satisfies Record<HighlightTone, string>;

export interface SearchRowProps {
  /** Two letters on a tinted square that mark the result type; hidden from assistive tech. */
  readonly tile: { readonly text: string; readonly tone: HighlightTone };
  readonly title: SnippetProps;
  readonly detail?: SnippetProps | undefined;
  /** Where the result lives: a course name, or "Page", "Action", "Word". */
  readonly where?: string | undefined;
  /** Selected outside cmdk; inside a cmdk item `data-selected` does the same. */
  readonly active?: boolean;
  readonly className?: string;
}

/** One search result: type tile, highlighted title, a one-line snippet and where it lives. */
export function SearchRow({ tile, title, detail, where, active, className }: SearchRowProps) {
  return (
    <div
      data-slot="search-row"
      data-active={active ? "true" : undefined}
      className={cn(
        "flex w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2 text-fg data-[active=true]:bg-hl-yellow-soft in-data-[selected=true]:bg-hl-yellow-soft",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex size-9 shrink-0 items-center justify-center rounded-md font-display text-sm font-bold",
          TILE_TONES[tile.tone],
        )}
      >
        {tile.text}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">
          <Snippet {...title} />
        </span>
        {detail?.text && (
          <span className="block truncate text-sm text-fg-muted [&_.break-words]:break-normal">
            <Snippet {...detail} />
          </span>
        )}
      </span>
      {where && (
        <span className="max-w-[40%] shrink-0 truncate text-sm text-fg-muted">{where}</span>
      )}
    </div>
  );
}
