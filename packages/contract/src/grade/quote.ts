/** The shortest quote that counts as evidence, after normalizing. */
export const MIN_QUOTE_CHARS = 8;

/**
 * Normalizes text for quote matching: NFKC, typographic quotes and dashes to ASCII, whitespace
 * collapsed to one space, trimmed and lower-cased.
 */
export function normalizeQuote(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/…/g, "...")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase();
}

/** True when `quote` appears in `text` word for word (after normalizing) and is long enough. */
export function quoteFound(quote: string, text: string): boolean {
  const needle = normalizeQuote(quote);
  if (needle.length < MIN_QUOTE_CHARS) {
    return false;
  }
  return normalizeQuote(text).includes(needle);
}
