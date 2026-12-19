/**
 * The theme registry: React-free and CSS-free, so non-React consumers (for example a server
 * validating `learner_setting.theme`) can import it through `@learn-rig/ui/themes`.
 */

export interface ThemeSpec {
  readonly id: string;
  readonly label: string;
  readonly colorScheme: "light" | "dark";
  /** The theme's CSS file, relative to this folder. */
  readonly file: string;
}

export const THEMES = [
  { id: "light", label: "Paper", colorScheme: "light", file: "light.css" },
  { id: "dark", label: "Graphite", colorScheme: "dark", file: "dark.css" },
] as const satisfies readonly ThemeSpec[];

export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_IDS: readonly ThemeId[] = THEMES.map((theme) => theme.id);

/** What a learner chooses: a theme, or follow the operating system. */
export type ThemePreference = "system" | ThemeId;
export const THEME_PREFERENCES: readonly ThemePreference[] = ["system", ...THEME_IDS];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && (THEME_IDS as readonly string[]).includes(value);
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || isThemeId(value);
}

/**
 * The theme to show. `system` (and any unknown value, such as an id from a newer version)
 * follows the operating system's color scheme.
 */
export function resolveThemePreference(preference: unknown, prefersDark: boolean): ThemeId {
  if (isThemeId(preference)) {
    return preference;
  }
  return prefersDark ? "dark" : "light";
}
