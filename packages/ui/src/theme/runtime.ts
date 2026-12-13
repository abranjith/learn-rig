import { formatHex, formatHex8, parse } from "culori";
import {
  resolveThemePreference,
  THEMES,
  type ThemeId,
  type ThemePreference,
} from "../themes/registry.ts";
import { COLOR_TOKEN_NAMES, type ColorTokenName, tokenVar } from "../tokens/registry.ts";

export const PREFERS_DARK_QUERY = "(prefers-color-scheme: dark)";
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Resolved token values, for widgets that cannot read CSS variables (Mermaid, xterm, React Flow). */
export interface ThemeTokens {
  readonly themeId: ThemeId;
  readonly colorScheme: "light" | "dark";
  readonly calm: boolean;
  readonly reducedMotion: boolean;
  /** Lowercase `#rrggbb`, or `#rrggbbaa` for a color with alpha. */
  readonly colors: Readonly<Record<ColorTokenName, string>>;
  readonly fonts: { readonly sans: string; readonly mono: string };
  /** Base corner radius in px. */
  readonly radius: number;
  /** Durations in ms; all 0 in calm mode or with reduced motion. */
  readonly motion: { readonly fast: number; readonly base: number; readonly slow: number };
}

/** The stylesheet is not loaded (or a token is not a valid value) where tokens were read. */
export class ThemeTokensError extends Error {
  readonly missing: readonly string[];

  constructor(missing: readonly string[]) {
    super(
      `@learn-rig/ui: theme tokens missing or invalid (is @learn-rig/ui/styles.css loaded?): ${missing.join(", ")}`,
    );
    this.name = "ThemeTokensError";
    this.missing = missing;
  }
}

export interface ThemeAttributes {
  readonly theme: ThemePreference;
  readonly calm: boolean;
}

/**
 * Sets `data-theme` (the resolved theme id) and `data-calm` on `root`; touches nothing else.
 * Idempotent. Returns the resolved theme id.
 */
export function applyThemeAttributes(
  root: HTMLElement,
  { theme, calm }: ThemeAttributes,
  prefersDark: boolean,
): ThemeId {
  const resolved = resolveThemePreference(theme, prefersDark);
  if (root.getAttribute("data-theme") !== resolved) {
    root.setAttribute("data-theme", resolved);
  }
  if (calm) {
    if (root.getAttribute("data-calm") !== "true") {
      root.setAttribute("data-calm", "true");
    }
  } else if (root.hasAttribute("data-calm")) {
    root.removeAttribute("data-calm");
  }
  return resolved;
}

function mediaMatches(view: Window | null, query: string): boolean {
  return typeof view?.matchMedia === "function" ? view.matchMedia(query).matches : false;
}

function normalizeColor(value: string): string | undefined {
  const color = parse(value);
  if (color === undefined) {
    return undefined;
  }
  return color.alpha !== undefined && color.alpha < 1 ? formatHex8(color) : formatHex(color);
}

/** Parses `120ms`, `0.2s`, `0s` or `0` to milliseconds. */
export function parseDuration(value: string): number | undefined {
  const match = /^(-?\d*\.?\d+)(ms|s)?$/.exec(value.trim());
  if (match === null || (match[2] === undefined && Number(match[1]) !== 0)) {
    return undefined;
  }
  const amount = Number(match[1]);
  return match[2] === "s" ? amount * 1000 : amount;
}

/** Parses `8px`, `0.5rem` or `0.5em` to px (rem and em against `rootFontSize`). */
export function parseLength(value: string, rootFontSize = 16): number | undefined {
  const match = /^(-?\d*\.?\d+)(px|rem|em)?$/.exec(value.trim());
  if (match === null || (match[2] === undefined && Number(match[1]) !== 0)) {
    return undefined;
  }
  const amount = Number(match[1]);
  return match[2] === "rem" || match[2] === "em" ? amount * rootFontSize : amount;
}

function closestAttribute(element: Element, name: string): string | null {
  return element.closest(`[${name}]`)?.getAttribute(name) ?? null;
}

/**
 * Reads the resolved token values that apply at `element` (default: the document root).
 * Throws {@link ThemeTokensError} listing the tokens that are missing or unparsable.
 */
export function getThemeTokens(element?: Element): ThemeTokens {
  const target = element ?? document.documentElement;
  const view = target.ownerDocument.defaultView;
  if (view === null) {
    throw new ThemeTokensError(["(element is not in a window)"]);
  }
  const style = view.getComputedStyle(target);
  const read = (name: string) => style.getPropertyValue(`--lr-${name}`).trim();
  const missing: string[] = [];

  const colors = {} as Record<ColorTokenName, string>;
  for (const name of COLOR_TOKEN_NAMES) {
    const value = normalizeColor(read(name));
    if (value === undefined) {
      missing.push(tokenVar(name));
    } else {
      colors[name] = value;
    }
  }
  const font = (name: "font-sans" | "font-mono") => {
    const value = read(name);
    if (value === "") {
      missing.push(tokenVar(name));
    }
    return value;
  };
  const fonts = { sans: font("font-sans"), mono: font("font-mono") };
  const rootFontSize =
    parseLength(view.getComputedStyle(target.ownerDocument.documentElement).fontSize) ?? 16;
  const radius = parseLength(read("radius"), rootFontSize);
  if (radius === undefined) {
    missing.push(tokenVar("radius"));
  }
  const duration = (name: "duration-fast" | "duration-base" | "duration-slow") => {
    const value = parseDuration(read(name));
    if (value === undefined) {
      missing.push(tokenVar(name));
    }
    return value ?? 0;
  };
  const motion = {
    fast: duration("duration-fast"),
    base: duration("duration-base"),
    slow: duration("duration-slow"),
  };
  if (missing.length > 0) {
    throw new ThemeTokensError(missing);
  }

  const attribute = closestAttribute(target, "data-theme");
  const themeId = resolveThemePreference(attribute, false);
  const colorScheme = THEMES.find((theme) => theme.id === themeId)?.colorScheme ?? "light";
  return {
    themeId,
    colorScheme,
    calm: closestAttribute(target, "data-calm") === "true",
    reducedMotion: mediaMatches(view, REDUCED_MOTION_QUERY),
    colors,
    fonts,
    radius: radius ?? 0,
    motion,
  };
}

/**
 * A cheap key of everything that changes token values at `element`: the closest `data-theme`
 * and `data-calm`, and the two media queries.
 */
export function themeSignature(element?: Element): string {
  const target = element ?? document.documentElement;
  const view = target.ownerDocument.defaultView;
  return [
    closestAttribute(target, "data-theme") ?? "",
    closestAttribute(target, "data-calm") ?? "",
    mediaMatches(view, PREFERS_DARK_QUERY),
    mediaMatches(view, REDUCED_MOTION_QUERY),
  ].join("|");
}

/**
 * Calls `listener` with fresh tokens whenever `data-theme` or `data-calm` changes on `element`
 * or an ancestor, or the color-scheme or reduced-motion preference changes. Returns an
 * unsubscribe function.
 */
export function subscribeThemeTokens(
  listener: (tokens: ThemeTokens) => void,
  element?: Element,
): () => void {
  const target = element ?? document.documentElement;
  const view = target.ownerDocument.defaultView;
  const notify = () => listener(getThemeTokens(target));

  const observer = new (view?.MutationObserver ?? MutationObserver)((records) => {
    if (records.length > 0) {
      notify();
    }
  });
  for (let node: Element | null = target; node !== null; node = node.parentElement) {
    observer.observe(node, { attributes: true, attributeFilter: ["data-theme", "data-calm"] });
  }
  const queries =
    typeof view?.matchMedia === "function"
      ? [view.matchMedia(PREFERS_DARK_QUERY), view.matchMedia(REDUCED_MOTION_QUERY)]
      : [];
  for (const query of queries) {
    query.addEventListener("change", notify);
  }
  return () => {
    observer.disconnect();
    for (const query of queries) {
      query.removeEventListener("change", notify);
    }
  };
}
