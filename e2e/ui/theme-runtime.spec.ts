import { expect, test } from "@playwright/test";
import type { ThemeTokens } from "../../packages/ui/src/theme/runtime.ts";
import { COLOR_TOKEN_NAMES } from "../../packages/ui/src/tokens/registry.ts";
import { themeTokenValues } from "../../packages/ui/test/support/theme-css.ts";
import { openStory, storyIds, storyUrl } from "./stories.ts";

// jsdom does not compute the cascade, so the unit tests cannot prove that the runtime reads the
// real theme files correctly. Here a real browser does: the Colors story renders
// getThemeTokens() as JSON, and every color must match the theme file it came from.

const COLORS_STORY = "foundations-colors--default";

for (const theme of ["light", "dark"] as const) {
  test(`getThemeTokens() returns every token from ${theme}.css`, async ({ page }) => {
    await openStory(page, COLORS_STORY, { theme, calm: false });
    const output = page.getByTestId("theme-tokens");
    await expect(output).not.toBeEmpty();
    const tokens = JSON.parse((await output.textContent()) ?? "") as ThemeTokens;
    expect(tokens.themeId).toBe(theme);
    expect(tokens.colorScheme).toBe(theme);
    const file = themeTokenValues(`${theme}.css`);
    for (const name of COLOR_TOKEN_NAMES) {
      expect(tokens.colors[name], name).toBe(file.get(name)?.toLowerCase());
    }
    expect(tokens.motion.base).toBeGreaterThan(0);
    expect(tokens.fonts.sans).toContain("Inter");
  });
}

test("calm mode zeroes motion in the runtime's view", async ({ page }) => {
  await openStory(page, COLORS_STORY, { theme: "light", calm: true });
  const output = page.getByTestId("theme-tokens");
  await expect(output).not.toBeEmpty();
  const tokens = JSON.parse((await output.textContent()) ?? "") as ThemeTokens;
  expect(tokens.calm).toBe(true);
  expect(tokens.motion).toEqual({ fast: 0, base: 0, slow: 0 });
});

test("an unknown story id fails clearly", () => {
  expect(() => storyUrl("patterns-nope--default", { theme: "light", calm: false })).toThrow(
    /Unknown story id "patterns-nope--default"/,
  );
  expect(storyIds().has(COLORS_STORY)).toBe(true);
});
