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
