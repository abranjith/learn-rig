import type { SearchResult } from "@learn-rig/contract";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Skeleton,
  Snippet,
  Text,
} from "@learn-rig/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { describeApiError } from "../../api/errors.js";
import { rigQuery, useSearch } from "../../api/queries.js";
import { depthLabel, lessonLabel } from "../../copy/index.js";
import { searchCopy } from "../../copy/search.js";
import { resultTarget } from "./result-target.js";

export function label(result: SearchResult[number], levels: readonly { label: string }[] = []) {
  switch (result.docType) {
    case "node":
      return searchCopy.topic;
    case "layer":
      return result.level === null
        ? searchCopy.lesson
        : lessonLabel(depthLabel(levels, result.level));
    case "bridge_entry":
      return searchCopy.bridge;
    case "cheat_sheet":
      return searchCopy.cheatSheet;
  }
}

export function SearchDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={searchCopy.title}
      description={searchCopy.description}
      shouldFilter={false}
      onCloseAutoFocus={onCloseAutoFocus}
      showCloseButton={false}
    >
      {open && <SearchResults onSelect={() => onOpenChange(false)} />}
    </CommandDialog>
  );
}

function SearchResults({ onSelect }: { onSelect: () => void }) {
  const [input, setInput] = useState("");
  const [debounced, setDebounced] = useState("");
  const client = useQueryClient();
  const navigate = useNavigate();
  const trimmed = input.trim();
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(trimmed), 150);
    return () => window.clearTimeout(timer);
  }, [trimmed]);
  const search = useSearch(debounced === trimmed ? debounced : "");
  const groups = new Map<string, SearchResult>();
  for (const result of search.data ?? []) {
    const group = groups.get(result.rigUuid);
    if (group) group.push(result);
    else groups.set(result.rigUuid, [result]);
  }
  const loading = trimmed.length >= 2 && (debounced !== trimmed || search.isPending);
  return (
    <>
      <CommandInput
        aria-label={searchCopy.inputLabel}
        value={input}
        onValueChange={setInput}
        maxLength={200}
        placeholder={searchCopy.placeholder}
        data-learn-rig-search=""
      />
      <CommandList label={searchCopy.searchResults}>
        {trimmed.length < 2 && (
          <Text className="p-4" tone="muted">
            {searchCopy.typeAtLeast2Characters}
          </Text>
        )}
        {loading && (
          <div role="status" aria-label={searchCopy.searching} className="space-y-2 p-4">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        )}
        {search.isError && (
          <Text role="alert" className="p-4">
            {describeApiError(search.error)}
          </Text>
        )}
        {search.data?.length === 0 && (
          <Text role="status" className="p-4">
            {searchCopy.noResults}
          </Text>
        )}
        {[...groups.entries()].map(([uuid, results]) => (
          <CommandGroup key={uuid} heading={results[0]?.rigId}>
            {results.map((result) => {
              const course = client.getQueryData(rigQuery(result.rigUuid).queryKey);
              const target = resultTarget(result);
              const key = `${target}/${result.docType}/${result.bridgeId ?? ""}`;
              return (
                <CommandItem
                  key={key}
                  value={key}
                  onSelect={() => {
                    onSelect();
                    void navigate(target);
                  }}
                >
                  <div className="space-y-1">
                    <div className="font-semibold">{result.title}</div>
                    <Text as="div" size="sm" tone="muted">
                      {label(
                        result,
                        course?.availability === "available" ? course.manifest.levels : [],
                      )}{" "}
                      · <Snippet {...result.snippet} />
                    </Text>
                  </div>
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
      </CommandList>
    </>
  );
}
