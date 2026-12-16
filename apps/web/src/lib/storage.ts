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
