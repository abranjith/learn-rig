/** A search filter; the same string is the `type` URL parameter. */
export const SEARCH_TYPES = ["all", "lessons", "courses", "pages", "words"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

/** Reads a filter from a URL or an input; anything unknown is "all". */
export function parseSearchType(value: unknown): SearchType {
  return typeof value === "string" && (SEARCH_TYPES as readonly string[]).includes(value)
    ? (value as SearchType)
    : "all";
}
