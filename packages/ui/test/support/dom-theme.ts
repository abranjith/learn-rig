import { readThemeFile } from "./theme-css.ts";

/** Loads the real token files (not Tailwind) into the jsdom document; returns a remover. */
export function installThemeCss(): () => void {
  const style = document.createElement("style");
  style.textContent = ["foundation.css", "light.css", "dark.css", "motion.css"]
    .map(readThemeFile)
    .join("\n");
  document.head.append(style);
  return () => style.remove();
}

export interface FakeMediaQuery {
  matches: boolean;
  set(matches: boolean): void;
  readonly listeners: number;
}

/** Replaces window.matchMedia with controllable queries; returns them by query text. */
export function fakeMatchMedia(initial: Record<string, boolean> = {}) {
  const queries = new Map<string, FakeMediaQuery & MediaQueryList>();
  const original = window.matchMedia;
  window.matchMedia = (query: string) => {
    let entry = queries.get(query);
    if (entry === undefined) {
      const target = new EventTarget();
      let count = 0;
      const media = {
        matches: initial[query] ?? false,
        media: query,
        onchange: null,
        get listeners() {
          return count;
        },
        set(matches: boolean) {
          media.matches = matches;
          target.dispatchEvent(Object.assign(new Event("change"), { matches, media: query }));
        },
        addEventListener(type: string, listener: EventListener) {
          count++;
          target.addEventListener(type, listener);
        },
        removeEventListener(type: string, listener: EventListener) {
          count--;
          target.removeEventListener(type, listener);
        },
        addListener() {},
        removeListener() {},
        dispatchEvent: (event: Event) => target.dispatchEvent(event),
      };
      entry = media as unknown as FakeMediaQuery & MediaQueryList;
      queries.set(query, entry);
    }
    return entry;
  };
  return {
    query: (text: string) => window.matchMedia(text) as unknown as FakeMediaQuery,
    restore: () => {
      window.matchMedia = original;
    },
  };
}
