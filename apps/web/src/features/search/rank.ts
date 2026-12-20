import type { SearchResult } from "@learn-rig/contract";
import type { ClientEntry, CourseEntry, RegistryEntry, WordEntry } from "./registry.js";
import type { SearchType } from "./types.js";

export type LessonHit = SearchResult[number];

export type SearchItem =
  | { readonly type: "lessons"; readonly hit: LessonHit }
  | { readonly type: "courses"; readonly entry: CourseEntry }
  | { readonly type: "pages"; readonly entry: RegistryEntry }
  | { readonly type: "words"; readonly entry: WordEntry };

export type ItemType = SearchItem["type"];

/** Text plus `[start, end)` UTF-16 ranges: the shape of the API's `snippet` and `Snippet`. */
export interface SnippetData {
  readonly text: string;
  readonly highlights: readonly (readonly [number, number])[];
}

export interface Ranked {
  readonly item: SearchItem;
  /** 0 exact title, 1 title or a title word starts with the query, 2 any other match. */
  readonly tier: 0 | 1 | 2;
  /** The API's own rank for lessons; the registry or list position for client entries. */
  readonly order: number;
  readonly title: SnippetData;
  readonly detail: SnippetData;
}

export interface ClientEntries {
  readonly courses: readonly CourseEntry[];
  readonly pages: readonly RegistryEntry[];
  readonly words: readonly WordEntry[];
}

/** Tie-break order between types: courses, pages and actions, lessons, words. */
export const TYPE_ORDER: Readonly<Record<ItemType, number>> = {
  courses: 0,
  pages: 1,
  lessons: 2,
  words: 3,
};

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** NFD, diacritics removed, lowercase, whitespace collapsed: like the server's search. */
export function normalize(text: string) {
  return fold(text).replace(/\s+/g, " ").trim();
}

/**
 * The normalised text with, for each of its characters, the original `[start, end)` range it
 * came from, so a match in the normalised text maps back to original offsets.
 */
function folded(text: string) {
  let out = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  let space = false;
  for (const char of text) {
    const end = offset + char.length;
    if (/\s/.test(char)) {
      if (!space) {
        out += " ";
        starts.push(offset);
        ends.push(end);
      }
      space = true;
    } else {
      space = false;
      // Push one map entry per UTF-16 unit, so indexes into `out` stay aligned.
      const piece = fold(char);
      out += piece;
      for (let unit = 0; unit < piece.length; unit++) {
        starts.push(offset);
        ends.push(end);
      }
    }
    offset = end;
  }
  return { out, starts, ends };
}

/**
 * Ranges in the original text where each query word matches, ignoring case and accents.
 * Overlapping and touching ranges are merged.
 */
export function highlightRanges(text: string, query: string): [number, number][] {
  const phrase = normalize(query);
  if (!phrase) return [];
  // The whole phrase first, so "start review" marks one range across the space.
  const words = [phrase, ...phrase.split(" ")];
  const { out, starts, ends } = folded(text);
  const ranges: [number, number][] = [];
  for (const word of words) {
    let index = out.indexOf(word);
    while (index !== -1) {
      ranges.push([starts[index] as number, ends[index + word.length - 1] as number]);
      index = out.indexOf(word, index + 1);
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

/** 0, 1 or 2 from the title alone, or undefined when the title doesn't start a match. */
function titleTier(title: string, query: string): 0 | 1 | undefined {
  const normal = normalize(title);
  if (normal === query) return 0;
  if (normal.startsWith(query)) return 1;
  const words = normal.split(/[^\p{L}\p{N}]+/u);
  return words.some((word, i) => i > 0 && word && `${words.slice(i).join(" ")}`.startsWith(query))
    ? 1
    : undefined;
}

function entryTier(entry: ClientEntry, query: string): 0 | 1 | 2 | undefined {
  const tier = titleTier(entry.title, query);
  if (tier !== undefined) return tier;
  const haystack = [entry.title, entry.description, ...entry.keywords].map(normalize);
  return haystack.some((text) => text.includes(query)) ? 2 : undefined;
}

function itemTitle(item: SearchItem) {
  return item.type === "lessons" ? item.hit.title : item.entry.title;
}

/**
 * Merges the API's lesson hits with the client entries for one query and sorts them: tier,
 * then type, then the source's own order, then title. Pure and deterministic.
 */
export function rankItems(
  query: string,
  apiHits: readonly LessonHit[],
  entries: ClientEntries,
): Ranked[] {
  const q = normalize(query);
  if (!q) return [];
  const ranked: Ranked[] = [];
  apiHits.forEach((hit, order) => {
    ranked.push({
      item: { type: "lessons", hit },
      tier: titleTier(hit.title, q) ?? 2,
      order,
      title: { text: hit.title, highlights: highlightRanges(hit.title, q) },
      detail: hit.snippet,
    });
  });
  const add = (item: SearchItem & { entry: ClientEntry }, order: number) => {
    const tier = entryTier(item.entry, q);
    if (tier === undefined) return;
    ranked.push({
      item,
      tier,
      order,
      title: { text: item.entry.title, highlights: highlightRanges(item.entry.title, q) },
      detail: {
        text: item.entry.description,
        highlights: highlightRanges(item.entry.description, q),
      },
    });
  };
  for (const [i, entry] of entries.courses.entries()) add({ type: "courses", entry }, i);
  for (const [i, entry] of entries.pages.entries()) add({ type: "pages", entry }, i);
  for (const [i, entry] of entries.words.entries()) add({ type: "words", entry }, i);
  return ranked.sort(
    (a, b) =>
      a.tier - b.tier ||
      TYPE_ORDER[a.item.type] - TYPE_ORDER[b.item.type] ||
      a.order - b.order ||
      itemTitle(a.item).localeCompare(itemTitle(b.item)),
  );
}

export interface ItemGroup {
  readonly type: ItemType;
  readonly items: readonly Ranked[];
}

/**
 * Groups ranked items by type. With "all", groups follow their best item and keep at most
 * `perGroup` items; with one type there is one group and no limit.
 */
export function groupItems(
  ranked: readonly Ranked[],
  type: SearchType,
  perGroup: number,
): ItemGroup[] {
  if (type !== "all") {
    const items = ranked.filter((r) => r.item.type === type);
    return items.length ? [{ type, items }] : [];
  }
  const groups = new Map<ItemType, Ranked[]>();
  for (const r of ranked) {
    const group = groups.get(r.item.type);
    if (!group) groups.set(r.item.type, [r]);
    else if (group.length < perGroup) group.push(r);
  }
  return [...groups].map(([groupType, items]) => ({ type: groupType, items }));
}

/** A stable key for a ranked item, unique within one result list. */
export function itemKey(item: SearchItem) {
  if (item.type !== "lessons") return `${item.type}:${item.entry.id}`;
  const { rigUuid, nodeId, docType, level, bridgeId } = item.hit;
  return `lessons:${rigUuid}/${nodeId}/${docType}/${level ?? ""}/${bridgeId ?? ""}`;
}
