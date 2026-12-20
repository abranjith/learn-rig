import {
  Button,
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  FilterChips,
  Icon,
  Kbd,
  ModalDialog,
  SearchRow,
  Skeleton,
  Text,
} from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { describeApiError } from "../../api/errors.js";
import { rigQuery } from "../../api/queries.js";
import { searchCopy } from "../../copy/search.js";
import { addRecentSearch, clearRecentSearches, readRecentSearches } from "../../lib/storage.js";
import * as paths from "../../routes/paths.js";
import { itemKey, type Ranked } from "./rank.js";
import type { WordEntry } from "./registry.js";
import { resultTarget } from "./result-target.js";
import { type RowContext, rowModel } from "./row-model.js";
import { shortcutLabel } from "./shortcut.js";
import { SEARCH_TYPES, type SearchType } from "./types.js";
import { useRunAction } from "./use-run-action.js";
import { API_MIN_LENGTH, useSearchItems } from "./use-search-items.js";

const PER_GROUP = 5;

export const filterOptions = SEARCH_TYPES.map((value) => ({
  value,
  label: searchCopy.filters[value],
}));

/** Where a chosen navigation result goes. Immediate actions and words have no target. */
export function itemTarget(ranked: Ranked): string | undefined {
  const { item } = ranked;
  if (item.type === "lessons") return resultTarget(item.hit);
  if (item.type === "courses") return item.entry.target;
  if (item.type === "pages") return item.entry.target;
  return undefined;
}

/** A row context that reads depth labels from the course details already cached. */
export function useRowContext(courses: RowContext["courses"]): RowContext {
  const client = useQueryClient();
  return {
    courses,
    levels: (uuid) => {
      const course = client.getQueryData(rigQuery(uuid).queryKey);
      return course?.availability === "available" ? course.manifest.levels : [];
    },
  };
}

/** Suggestion chips: fixed queries that show what search can do. */
export function SuggestionChips({ onPick }: { onPick: (query: string) => void }) {
  return (
    <div className="space-y-2">
      <Text size="sm" tone="muted">
        {searchCopy.tryOne}
      </Text>
      <ul className="flex flex-wrap gap-2">
        {searchCopy.suggestions.map((suggestion) => (
          <li key={suggestion}>
            <Button variant="outline" size="sm" onClick={() => onPick(suggestion)}>
              {suggestion}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The meaning of one word, with its command-line name when it has one. */
export function WordDefinition({ entry }: { entry: WordEntry }) {
  return (
    <div className="space-y-2">
      <Text>{entry.word.meaning}</Text>
      {entry.word.cli && (
        <Text size="sm" tone="muted">
          {searchCopy.command} <code>{entry.word.cli}</code>
        </Text>
      )}
    </div>
  );
}

/**
 * The search command centre: a native modal dialog around a `<search>` landmark and the cmdk
 * listbox. It keeps the last query and filter while the page stays open.
 */
const SEE_ALL = "see-all";

export function SearchDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState<SearchType>("all");
  const [word, setWord] = useState<WordEntry>();
  const [recent, setRecent] = useState(readRecentSearches);
  const input = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const runAction = useRunAction();
  const chipsName = useId();
  const results = useSearchItems(query, type, PER_GROUP);
  const context = useRowContext(results.courses);
  // cmdk keeps a selected value while the list changes under it. Results that arrive later (the
  // server's lessons) would leave "See all results" selected, so a new list selects its top row.
  const [selected, setSelected] = useState("");
  const keys = results.groups.flatMap((group) => group.items.map((ranked) => itemKey(ranked.item)));
  const top = keys[0] ?? SEE_ALL;
  const signature = keys.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset only when the list itself changes.
  useEffect(() => setSelected(top), [signature]);

  useEffect(() => {
    if (!open) return;
    setRecent(readRecentSearches());
    setWord(undefined);
    // The browser focuses the first control; also select the kept query so typing replaces it.
    const frame = requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  function close() {
    onOpenChange(false);
  }

  function remember() {
    setRecent(addRecentSearch(results.query));
  }

  function choose(ranked: Ranked) {
    const { item } = ranked;
    if (item.type === "words") {
      setWord(item.entry);
      // The input leaves the page: keep focus inside the panel so Escape reaches it.
      requestAnimationFrame(() => back.current?.focus());
      return;
    }
    if (item.type === "pages" && !item.entry.confirm && item.entry.action) {
      close();
      runAction(item.entry.action);
      return;
    }
    const target = itemTarget(ranked);
    if (!target) return;
    remember();
    close();
    void navigate(target);
  }

  function backToResults() {
    setWord(undefined);
    requestAnimationFrame(() => input.current?.focus());
  }

  function keyDown(event: KeyboardEvent) {
    // The first Escape only closes a definition; the browser never sees it as a close request.
    if (event.key === "Escape" && word) {
      event.preventDefault();
      event.stopPropagation();
      backToResults();
    }
  }

  const shortQuery = results.query.length === 0;
  const nothing = !shortQuery && results.total === 0 && !results.loading && !results.error;
  const lessonsVisible = type === "all" || type === "lessons";
  const hasLessonsGroup = results.groups.some((group) => group.type === "lessons");
  const lessonStatus = lessonsVisible && (results.loading || results.error) && !hasLessonsGroup;

  function lessonExtras() {
    return (
      <>
        {results.loading && (
          <div role="status" aria-label={searchCopy.searching} className="px-2 py-1">
            <Skeleton className="h-12" />
          </div>
        )}
        {results.error && (
          <Text role="alert" size="sm" className="px-2 py-2">
            {describeApiError(results.error)}
          </Text>
        )}
      </>
    );
  }

  return (
    <ModalDialog open={open} onOpenChange={onOpenChange} label={searchCopy.title}>
      <search className="flex min-h-0 flex-1 flex-col" onKeyDown={keyDown}>
        {word ? (
          <section aria-labelledby={`${chipsName}-word`} className="space-y-4 p-6">
            <Button ref={back} variant="ghost" size="sm" onClick={backToResults}>
              <Icon name="chevron-left" size="sm" />
              {searchCopy.back}
            </Button>
            <h2 id={`${chipsName}-word`} className="font-display text-2xl font-bold">
              {word.title}
            </h2>
            <WordDefinition entry={word} />
            <Link
              className="text-accent underline-offset-4 hover:underline"
              to={paths.words()}
              onClick={close}
            >
              {searchCopy.seeAllWords}
            </Link>
          </section>
        ) : (
          <Command
            shouldFilter={false}
            value={selected}
            onValueChange={setSelected}
            loop
            label={searchCopy.inputLabel}
            className="flex min-h-0 flex-1 flex-col bg-transparent"
          >
            <div className="border-b border-border px-2 [&_[data-slot=command-input-wrapper]]:h-16 [&_[data-slot=command-input-wrapper]]:border-0">
              <CommandInput
                ref={input}
                aria-label={searchCopy.inputLabel}
                value={query}
                onValueChange={setQuery}
                maxLength={200}
                placeholder={searchCopy.placeholder}
                data-learn-rig-search=""
                className="h-14 font-display text-xl"
              />
            </div>
            <FilterChips
              className="border-b border-border px-4 py-3"
              legend={searchCopy.filterLegend}
              name={chipsName}
              options={filterOptions}
              value={type}
              onValueChange={setType}
            />
            <CommandList label={searchCopy.searchResults} className="max-h-none flex-1 p-2">
              {shortQuery && (
                <div className="space-y-4 p-2">
                  {recent.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Text size="sm" tone="muted" className="inline-flex items-center gap-2">
                          <Icon name="history" size="sm" /> {searchCopy.recent}
                        </Text>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            clearRecentSearches();
                            setRecent([]);
                          }}
                        >
                          {searchCopy.clearRecent}
                        </Button>
                      </div>
                      <ul aria-label={searchCopy.recent} className="flex flex-wrap gap-2">
                        {recent.map((item) => (
                          <li key={item}>
                            <Button variant="secondary" size="sm" onClick={() => setQuery(item)}>
                              {item}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <SuggestionChips onPick={setQuery} />
                  <Text tone="muted">{searchCopy.emptyHint}</Text>
                </div>
              )}
              {nothing && (
                <div className="space-y-4 p-2">
                  <Text role="status">{searchCopy.nothingMatches(results.query)}</Text>
                  <SuggestionChips onPick={setQuery} />
                </div>
              )}
              {lessonStatus && (
                <CommandGroup heading={searchCopy.groups.lessons}>{lessonExtras()}</CommandGroup>
              )}
              {results.groups.map((group) => (
                <CommandGroup key={group.type} heading={searchCopy.groups[group.type]}>
                  {group.items.map((ranked) => {
                    const key = itemKey(ranked.item);
                    return (
                      <CommandItem
                        key={key}
                        value={key}
                        onSelect={() => choose(ranked)}
                        className="p-0 data-[selected=true]:bg-transparent"
                      >
                        <SearchRow {...rowModel(ranked, context)} />
                      </CommandItem>
                    );
                  })}
                  {group.type === "lessons" && lessonExtras()}
                </CommandGroup>
              ))}
              {results.query.length >= API_MIN_LENGTH && (
                <CommandItem
                  value={SEE_ALL}
                  onSelect={() => {
                    remember();
                    close();
                    void navigate(paths.search(results.query, type));
                  }}
                  className="mt-1 justify-between px-3 py-3 font-semibold data-[selected=true]:bg-hl-yellow-soft"
                >
                  {searchCopy.seeAll}
                  <Icon name="arrow-right" size="sm" />
                </CommandItem>
              )}
            </CommandList>
            <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-[13px] text-fg-muted">
              <span className="inline-flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> {searchCopy.keys.move}
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>Enter</Kbd> {searchCopy.keys.open}
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>/</Kbd> <Kbd>{shortcutLabel()}</Kbd> {searchCopy.keys.fromAnywhere}
              </span>
              {!shortQuery && (
                <span className="ml-auto" aria-live="polite">
                  {searchCopy.resultCount(results.total)}
                </span>
              )}
            </footer>
          </Command>
        )}
      </search>
    </ModalDialog>
  );
}
