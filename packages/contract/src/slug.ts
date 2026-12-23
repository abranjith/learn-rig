import { CONTENT_ID_PATTERN, MAX_CONTENT_ID_LENGTH } from "./ids.js";

/** Longest slug made from a suggestion, leaving room for a `-<n>` suffix. */
export const MAX_SLUG_LENGTH = 120;

/**
 * Turns an agent's suggestion into a content id: lowercase, accents folded (NFKD, combining
 * marks dropped), every run of other characters turned into one `-`, trimmed to 120 characters.
 * An empty result becomes `<fallbackPrefix>-1`. Pure.
 */
export function toContentId(suggestion: string, fallbackPrefix: string): string {
  const slug = suggestion
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, "");
  if (slug !== "" && CONTENT_ID_PATTERN.test(slug)) {
    return slug;
  }
  const prefix = toContentIdOrUndefined(fallbackPrefix) ?? "id";
  return `${prefix}-1`;
}

function toContentIdOrUndefined(value: string): string | undefined {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? undefined : slug;
}

/** `<id>-<n>`, shortened so it stays within the content id limit. */
export function withSuffix(id: string, n: number): string {
  const suffix = `-${n}`;
  const base = id.slice(0, MAX_CONTENT_ID_LENGTH - suffix.length).replace(/-+$/, "");
  return `${base}${suffix}`;
}

/** The first of `<base>`, `<base>-2`, `<base>-3`, … that isn't used yet. */
export function freeId(base: string, used: ReadonlySet<string>): string {
  let id = base;
  for (let n = 2; used.has(id); n += 1) {
    id = withSuffix(base, n);
  }
  return id;
}
