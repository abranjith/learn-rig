import { type BeatMode, isThemePreference, type ThemeAttributes } from "@learn-rig/ui";

const APPEARANCE = "learn-rig.appearance";
const READER_MODE = "learn-rig.reader-mode";

function read(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The current tab still works when browser storage is unavailable.
  }
}

export function appearance(theme: unknown, calm: unknown): ThemeAttributes {
  return {
    theme: typeof theme === "string" && isThemePreference(theme) ? theme : "system",
    calm: calm === true,
  };
}

export function readAppearance(): ThemeAttributes {
  try {
    const value = JSON.parse(read(APPEARANCE) ?? "null");
    return appearance(value?.theme, value?.calm);
  } catch {
    return appearance(undefined, undefined);
  }
}

export function writeAppearance(value: ThemeAttributes) {
  write(APPEARANCE, JSON.stringify(value));
}

export function readReaderMode(): BeatMode {
  return read(READER_MODE) === "scroll" ? "scroll" : "step";
}

export function writeReaderMode(value: BeatMode) {
  write(READER_MODE, value);
}

const DRAFT = "arena-draft";
const draftKey = (rig: string, scenario: string) => `${DRAFT}:${rig}:${scenario}`;

/** An unsent Arena answer, kept on this device only. */
export function readDraft(rig: string, scenario: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(read(draftKey(rig, scenario)) ?? "null");
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

export function writeDraft(rig: string, scenario: string, sections: Record<string, string>) {
  write(draftKey(rig, scenario), JSON.stringify(sections));
}

export function clearDraft(rig: string, scenario: string) {
  try {
    window.localStorage.removeItem(draftKey(rig, scenario));
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

const RECENT_SEARCHES = "learn-rig.recent-searches";
const RECENT_LIMIT = 5;

/** Recent searches, newest first, kept in this browser only and never sent anywhere. */
export function readRecentSearches(): string[] {
  try {
    const value: unknown = JSON.parse(read(RECENT_SEARCHES) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((item): item is string => typeof item === "string" && item.trim() !== "")
      .map((item) => item.trim())
      .slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

/** Puts a query first, drops case-insensitive duplicates and keeps the newest five. */
export function addRecentSearch(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return readRecentSearches();
  const next = [
    trimmed,
    ...readRecentSearches().filter((item) => item.toLowerCase() !== trimmed.toLowerCase()),
  ].slice(0, RECENT_LIMIT);
  write(RECENT_SEARCHES, JSON.stringify(next));
  return next;
}

export function clearRecentSearches() {
  try {
    window.localStorage.removeItem(RECENT_SEARCHES);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

const HOW_IT_WORKS = "learn-rig.how-it-works";

/** True once the learner has pressed "Got it" on the first-run explainer. */
export function readHowItWorksDismissed() {
  return read(HOW_IT_WORKS) === "dismissed";
}

export function dismissHowItWorks() {
  write(HOW_IT_WORKS, "dismissed");
}
