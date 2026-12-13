import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ThemeId, ThemePreference } from "../themes/registry.ts";
import { resolveThemePreference } from "../themes/registry.ts";
import {
  applyThemeAttributes,
  getThemeTokens,
  PREFERS_DARK_QUERY,
  subscribeThemeTokens,
  type ThemeTokens,
  themeSignature,
} from "./runtime.ts";

export interface ThemeState {
  /** What the learner chose. */
  readonly preference: ThemePreference;
  /** The theme shown. */
  readonly resolved: ThemeId;
  readonly calm: boolean;
}

const ThemeContext = createContext<ThemeState | null>(null);

function prefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(PREFERS_DARK_QUERY).matches;
}

export interface ThemeProviderProps {
  /** The learner's theme setting. `system` follows the operating system. */
  readonly theme: ThemePreference;
  /** Calm mode: motion off; FEAT-013 also hides game chrome with the `calm:` variant. */
  readonly calm: boolean;
  readonly children?: ReactNode;
}

/**
 * Applies `data-theme` and `data-calm` to the document root and keeps them in sync with the
 * props and, for `system`, the operating system's color scheme. Persists nothing.
 */
export function ThemeProvider({ theme, calm, children }: ThemeProviderProps) {
  const [resolved, setResolved] = useState<ThemeId>(() =>
    resolveThemePreference(theme, prefersDark()),
  );

  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => setResolved(applyThemeAttributes(root, { theme, calm }, prefersDark()));
    apply();
    if (theme !== "system" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const query = window.matchMedia(PREFERS_DARK_QUERY);
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [theme, calm]);

  const value = useMemo<ThemeState>(
    () => ({ preference: theme, resolved, calm }),
    [theme, resolved, calm],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** The current theme state. Must be used inside {@link ThemeProvider}. */
export function useTheme(): ThemeState {
  const state = useContext(ThemeContext);
  if (state === null) {
    throw new Error("useTheme must be used inside <ThemeProvider>");
  }
  return state;
}

/**
 * Resolved token values at the document root, re-read when the theme, calm mode or the
 * reduced-motion preference changes. For Mermaid, xterm and React Flow (see adapters.ts).
 */
export function useThemeTokens(): ThemeTokens {
  const cache = useRef<{ key: string; tokens: ThemeTokens } | null>(null);
  return useSyncExternalStore(
    (onChange) => subscribeThemeTokens(onChange),
    () => {
      const key = themeSignature();
      if (cache.current?.key !== key) {
        cache.current = { key, tokens: getThemeTokens() };
      }
      return cache.current.tokens;
    },
  );
}
