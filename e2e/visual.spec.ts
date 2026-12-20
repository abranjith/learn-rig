import { existsSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import startSmokeServer from "./serve-setup.js";

/**
 * Screenshots of Home (first run and returning), the open search dialog, `/search?q=review`,
 * the course, a lesson (top, Check yourself and Learn more › Sources) and Beat your best in
 * Paper, Graphite and with game elements off. Baselines are Linux-only; a screenshot without
 * a committed baseline for this platform is skipped rather than written, so other hosts and a
 * first CI run stay green. Each case runs on its own server so the first run is deterministic.
 */
const THEMES = [
  { name: "paper", scheme: "light", calm: false },
  { name: "graphite", scheme: "dark", calm: false },
  { name: "calm", scheme: "light", calm: true },
] as const;

async function snap(page: Page, name: string) {
  const baseline = test.info().snapshotPath(name);
  if (!existsSync(baseline)) {
    test.info().annotations.push({ type: "skipped", description: `No baseline: ${name}` });
    return;
  }
  await expect(page).toHaveScreenshot(name, { fullPage: true });
}

/** Freezes what changes between runs: the greeting's hour and the date. */
async function stable(page: Page) {
  await page.clock.setFixedTime(new Date("2026-06-15T09:00:00Z"));
}

for (const theme of THEMES) {
  test(`Home, search and results in ${theme.name}`, async ({ page }) => {
    test.setTimeout(90_000);
    test.skip(process.platform !== "linux", "Screenshot baselines are Linux-only.");
    const stop = await startSmokeServer();
    try {
      const url = process.env.LEARN_RIG_E2E_URL;
      if (!url) throw new Error("Missing serve URL");
      await stable(page);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.emulateMedia({ colorScheme: theme.scheme, reducedMotion: "reduce" });
      await page.goto(url);
      await expect(page.getByTestId("rig-card").first()).toBeVisible();
      if (theme.calm) {
        await page.keyboard.press("Control+k");
        await page.keyboard.type("turn off game");
        await page.keyboard.press("Enter");
        await page.getByRole("button", { name: "Undo" }).waitFor();
        await page.keyboard.press("Escape");
      }
      await snap(page, `home-first-run-${theme.name}.png`);

      await page.getByTestId("how-it-works").getByRole("button", { name: "Got it" }).click();
      await expect(page.getByTestId("how-it-works")).toHaveCount(0);
      await snap(page, `home-${theme.name}.png`);

      await page.keyboard.press("Control+k");
      await page.getByRole("combobox", { name: "Search" }).fill("review");
      await expect(page.getByRole("option").first()).toBeVisible();
      await snap(page, `search-dialog-${theme.name}.png`);
      await page.keyboard.press("Escape");

      await page.goto(new URL("/search?q=review", url).href);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await snap(page, `search-page-${theme.name}.png`);
      await page.goto(url);
      await page.getByTestId("rig-card").getByRole("link", { name: "AWS architecture" }).click();
      await expect(page.locator("[data-topic]")).toHaveCount(7);
      await snap(page, `course-map-${theme.name}.png`);
      await page.getByRole("radio", { name: "List" }).click();
      await expect(page.locator('section[id^="chapter-"]')).toHaveCount(2);
      await snap(page, `course-list-${theme.name}.png`);
      await page.getByRole("link", { name: "Course tools", exact: true }).click();
      await expect(page.getByRole("region", { name: "Write and improve" })).toBeVisible();
      await snap(page, `course-tools-${theme.name}.png`);

      // The lesson (FEAT-019): top, Check yourself, Learn more › Sources, and Beat your best.
      const course = page.url().replace(/\/tools$/, "");
      await page.goto(`${course}/topics/vpc-basics/0`);
      await expect(page.getByRole("navigation", { name: "Lesson progress" })).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await snap(page, `lesson-top-${theme.name}.png`);
      await page.getByRole("region", { name: "Check yourself" }).scrollIntoViewIfNeeded();
      await snap(page, `lesson-check-${theme.name}.png`);
      await page.locator("details#sources > summary").click();
      await snap(page, `lesson-sources-${theme.name}.png`);
      await page.goto(`${course}/topics/vpc-basics/0/replay`);
      await page.getByRole("button", { name: "Start" }).click();
      await snap(page, `replay-${theme.name}.png`);
      await page.getByTestId("journey-chip").click();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      if (!theme.calm)
        await expect(page.locator("#stickers [data-pattern=codex-card]").first()).toBeVisible();
      await snap(page, `journey-${theme.name}.png`);
      if (!theme.calm) {
        await page.locator("#stickers").scrollIntoViewIfNeeded();
        await snap(page, `stickers-${theme.name}.png`);
        await page.route("**/api/today", async (route) => {
          const response = await route.fetch();
          const data = await response.json();
          Object.assign(data.summary, { level: 2, xp: 100, levelStartXp: 100, nextLevelXp: 300 });
          await route.fulfill({ response, json: data });
        });
        await page.reload();
        await expect(page.getByRole("dialog", { name: /became/ })).toBeVisible();
        await snap(page, `level-up-${theme.name}.png`);
      }
    } finally {
      await stop();
    }
  });
}
