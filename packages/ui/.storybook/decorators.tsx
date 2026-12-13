import type { Decorator } from "@storybook/react-vite";
import { useLayoutEffect } from "react";
import { applyThemeAttributes, THEMES, type ThemeId } from "../src/index.ts";

export const THEME_GLOBAL_VALUES = ["light", "dark", "side-by-side"] as const;
export type ThemeGlobal = (typeof THEME_GLOBAL_VALUES)[number];

function isThemeId(value: unknown): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

/**
 * Applies the toolbar's theme and calm mode to the document root. `side-by-side` renders the
 * story once per theme, each panel scoped with its own data-theme attribute, so one a11y run
 * covers every theme.
 */
export const withTheme: Decorator = (Story, context) => {
  const theme = context.globals.theme as ThemeGlobal | undefined;
  const calm = context.globals.calm === "on";
  const rootTheme: ThemeId = isThemeId(theme) ? theme : "light";

  useLayoutEffect(() => {
    applyThemeAttributes(document.documentElement, { theme: rootTheme, calm }, false);
  }, [rootTheme, calm]);

  if (theme !== "side-by-side") {
    return (
      <div className="min-h-screen bg-bg p-6 text-fg">
        <Story />
      </div>
    );
  }
  return (
    <div className="grid min-h-screen grid-cols-1 md:grid-cols-2">
      {THEMES.map((spec) => (
        <section
          key={spec.id}
          data-theme={spec.id}
          aria-label={`${spec.label} theme`}
          className="bg-bg p-6 text-fg"
        >
          <Story />
        </section>
      ))}
    </div>
  );
};
