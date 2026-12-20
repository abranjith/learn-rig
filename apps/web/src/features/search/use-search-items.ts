import { useEffect, useMemo, useState } from "react";
import { useRigs, useSearch, useSettings, useSettingsValue } from "../../api/queries.js";
import { glossary } from "../../copy/glossary.js";
import { groupItems, rankItems } from "./rank.js";
import { courseEntries, courseToolEntries, visibleEntries, wordEntries } from "./registry.js";
import type { SearchType } from "./types.js";

/** Below this many characters only client sources answer; the API needs at least two. */
export const API_MIN_LENGTH = 2;
const DEBOUNCE_MS = 150;
const words = wordEntries(glossary);
const NO_HITS: never[] = [];

/**
 * Search results for one query and filter: client entries at once, the API's lessons after a
 * 150 ms pause. `perGroup` limits each group when the filter is "all".
 */
export function useSearchItems(
  query: string,
  type: SearchType,
  perGroup = Number.POSITIVE_INFINITY,
) {
  const trimmed = query.trim();
  const [debounced, setDebounced] = useState(trimmed);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(trimmed), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [trimmed]);
  const wantsLessons = type === "all" || type === "lessons";
  const apiQuery = wantsLessons && debounced === trimmed ? debounced : "";
  const search = useSearch(apiQuery);
  const rigs = useRigs();
  const settings = useSettingsValue(useSettings().data);
  const theme = settings?.theme ?? "system";
  const calm = settings?.calmMode ?? false;
  const lessonMode = settings?.lessonMode ?? "scroll";
  const courses = useMemo(() => courseEntries(rigs.data?.rigs ?? []), [rigs.data]);
  const pages = useMemo(
    () => [
      ...visibleEntries({ theme, calm, lessonMode }),
      ...courseToolEntries(rigs.data?.rigs ?? []),
    ],
    [theme, calm, lessonMode, rigs.data],
  );
  const hits = apiQuery && search.data ? search.data : NO_HITS;
  const groups = useMemo(
    () => groupItems(rankItems(trimmed, hits, { courses, pages, words }), type, perGroup),
    [trimmed, hits, courses, pages, type, perGroup],
  );
  const apiActive = wantsLessons && trimmed.length >= API_MIN_LENGTH;
  return {
    query: trimmed,
    groups,
    courses,
    total: groups.reduce((sum, group) => sum + group.items.length, 0),
    loading: apiActive && (debounced !== trimmed || search.isPending),
    error: apiActive && search.isError ? search.error : undefined,
  };
}
