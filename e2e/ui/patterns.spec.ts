import { expect, test } from "@playwright/test";
import { openStory, type StoryGlobals } from "./stories.ts";

// Baselines are rendered on Linux only (CI and the Playwright Docker image); font rasterisation
// differs per platform, so other platforms skip instead of comparing against Linux pixels.
test.skip(process.platform !== "linux", "Screenshot baselines are Linux-only");

const STORIES = [
  ["choice-card", "components-choicecard--default"],
  ["highlight", "components-highlight--default"],
  ["segmented-control", "components-segmentedcontrol--default"],
  ["icon-button", "components-iconbutton--default"],
  ["beat-stepper", "patterns-beatstepper--default"],
  ["follow-up-answered", "patterns-followupquestion--correct"],
  ["bridge", "patterns-mappingcallout--bridge-with-sources"],
  ["codex-tiers", "patterns-mastery--all-tiers"],
  ["streak", "patterns-game--streak"],
  ["quests", "patterns-game--quests"],
  ["combo", "patterns-game--combo"],
  ["job-running", "patterns-jobstatus--running"],
  ["build-status", "patterns-buildstatus--running"],
  ["change-list", "patterns-change-list--update"],
  ["build-indicator", "patterns-buildindicator--running"],
  ["sources-open", "patterns-sourcespanel--open"],
] as const;

const MODES: readonly (readonly [string, StoryGlobals])[] = [
  ["light", { theme: "light", calm: false }],
  ["dark", { theme: "dark", calm: false }],
  ["calm", { theme: "light", calm: true }],
];

for (const [name, id] of STORIES) {
  for (const [mode, globals] of MODES) {
    test(`${name} (${mode})`, async ({ page }) => {
      await openStory(page, id, globals);
      if (globals.calm) {
        // Calm mode zeroes every duration token, so nothing in the story may move.
        const moving = await page.evaluate(() => {
          const zero = (value: string) => value.split(",").every((part) => part.trim() === "0s");
          // The story and its portals (sheets render outside #storybook-root); Storybook's own docs
          // chrome lives in the same iframe and is not ours to check.
          return [...document.querySelectorAll("body *")]
            .filter((element) => element.closest('#storybook-docs, [class*="sb-"]') === null)
            .map((element) => {
              const style = getComputedStyle(element);
              return {
                element,
                animation: style.animationDuration,
                transition: style.transitionDuration,
              };
            })
            .filter(({ animation, transition }) => !zero(animation) || !zero(transition))
            .map(
              ({ element, animation, transition }) =>
                `${element.tagName.toLowerCase()}.${element.className}: ${animation} / ${transition}`,
            );
        });
        expect(moving).toEqual([]);
      }
      await expect(page).toHaveScreenshot(`${name}-${mode}.png`, { fullPage: true });
    });
  }
}
