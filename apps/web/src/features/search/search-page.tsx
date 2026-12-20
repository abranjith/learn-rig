import { Button, FilterChips, Heading, Icon, SearchRow, Skeleton, Text } from "@learn-rig/ui";
import { type FormEvent, useEffect, useId } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { describeApiError } from "../../api/errors.js";
import { searchCopy } from "../../copy/search.js";
import { addRecentSearch } from "../../lib/storage.js";
import * as paths from "../../routes/paths.js";
import { itemKey, type Ranked } from "./rank.js";
import { rowModel } from "./row-model.js";
import {
  filterOptions,
  itemTarget,
  SuggestionChips,
  useRowContext,
  WordDefinition,
} from "./search-dialog.js";
import { parseSearchType } from "./types.js";
import { useRunAction } from "./use-run-action.js";
import { API_MIN_LENGTH, useSearchItems } from "./use-search-items.js";

/**
 * `/search?q=&type=`: every result for a query, grouped by type. The query and filter live only
 * in the URL, so links can be shared and Back and Forward restore them.
 */
export function SearchPage() {
  const [params] = useSearchParams();
  const q = (params.get("q") ?? "").slice(0, 200);
  const type = parseSearchType(params.get("type"));
  const navigate = useNavigate();
  const runAction = useRunAction();
  const results = useSearchItems(q, type);
  const context = useRowContext(results.courses);
  const id = useId();
  const short = results.query.length < API_MIN_LENGTH;
  const heading = short ? searchCopy.title : searchCopy.resultsFor(results.query);

  useEffect(() => {
    const original = document.title;
    document.title = heading;
    return () => {
      document.title = original;
    };
  }, [heading]);

  function go(query: string, nextType = type) {
    void navigate(paths.search(query.trim(), nextType), { replace: true });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    // The CSP has form-action 'none': the form never submits natively.
    event.preventDefault();
    go(String(new FormData(event.currentTarget).get("q") ?? ""));
  }

  function row(ranked: Ranked) {
    const { item } = ranked;
    const model = rowModel(ranked, context);
    if (item.type === "words")
      return (
        <details className="rounded-lg [&[open]>summary>div]:bg-hl-yellow-soft">
          <summary className="cursor-pointer list-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <SearchRow {...model} />
          </summary>
          <div className="px-14 pt-1 pb-3">
            <WordDefinition entry={item.entry} />
          </div>
        </details>
      );
    if (item.type === "pages" && !item.entry.confirm && item.entry.action) {
      const action = item.entry.action;
      return (
        <button
          type="button"
          className="block w-full rounded-lg text-left outline-none hover:[&>div]:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => runAction(action)}
        >
          <SearchRow {...model} />
        </button>
      );
    }
    const target = itemTarget(ranked);
    return (
      <Link
        to={target ?? paths.home()}
        onClick={() => addRecentSearch(results.query)}
        className="block rounded-lg outline-none hover:[&>div]:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-ring"
      >
        <SearchRow {...model} />
      </Link>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <search className="block space-y-4">
        <Heading level={1} className="text-balance">
          {heading}
        </Heading>
        <form key={q} onSubmit={submit} className="flex gap-2">
          <label htmlFor={`${id}-q`} className="sr-only">
            {searchCopy.inputLabel}
          </label>
          <input
            id={`${id}-q`}
            type="search"
            name="q"
            defaultValue={q}
            maxLength={200}
            placeholder={searchCopy.placeholder}
            className="h-12 min-w-0 flex-1 rounded-lg border border-border-strong bg-surface px-4 text-[15px] text-fg outline-none placeholder:text-fg-muted focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button type="submit" variant="outline" size="lg">
            <Icon name="search" size="sm" />
            {searchCopy.inputLabel}
          </Button>
        </form>
        <FilterChips
          legend={searchCopy.filterLegend}
          name={`${id}-type`}
          options={filterOptions}
          value={type}
          onValueChange={(next) => go(results.query, next)}
        />
      </search>
      {short && (
        <div className="space-y-4">
          <Text tone="muted">{searchCopy.emptyHint}</Text>
          <SuggestionChips onPick={(query) => go(query)} />
        </div>
      )}
      {!short && results.total === 0 && !results.loading && !results.error && (
        <div className="space-y-4">
          <Text role="status">{searchCopy.nothingMatches(results.query)}</Text>
          <SuggestionChips onPick={(query) => go(query)} />
        </div>
      )}
      {!short && results.error && <Text role="alert">{describeApiError(results.error)}</Text>}
      {!short && results.loading && <Skeleton className="h-16" aria-label={searchCopy.searching} />}
      {!short &&
        results.groups.map((group) => (
          <section key={group.type} aria-labelledby={`${id}-${group.type}`} className="space-y-2">
            <Heading id={`${id}-${group.type}`} level={2} className="text-xl">
              {searchCopy.groups[group.type]}
            </Heading>
            <ul className="space-y-1">
              {group.items.map((ranked) => (
                <li key={itemKey(ranked.item)}>{row(ranked)}</li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}
