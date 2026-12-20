import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, type Page, test } from "@playwright/test";
import { findBannedTerms } from "../scripts/checks/match-vocabulary.ts";
import startSmokeServer from "./serve-setup.js";

// Reuse the same axe engine as the Storybook accessibility checks.
const ui = createRequire(new URL("../packages/ui/package.json", import.meta.url));
const axe = createRequire(ui.resolve("@storybook/addon-a11y")).resolve("axe-core");
async function audit(page: Page, selector: string) {
  await page.evaluate(readFileSync(axe, "utf8"));
  const issues = await page.evaluate(async (target) => {
    const api = (
      window as unknown as {
        axe: {
          run: (
            root: string,
            opts: unknown,
          ) => Promise<{
            violations: { id: string; nodes: { target: string[]; failureSummary: string }[] }[];
          }>;
        };
      }
    ).axe;
    const { violations } = await api.run(target, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])]);
  }, selector);
  expect(issues).toEqual([]);
  const { banned } = JSON.parse(readFileSync("scripts/checks/config/vocabulary.json", "utf8"));
  // biome-ignore lint/performance/useDomNodeTextContent: check only learner-visible text.
  expect(findBannedTerms(await page.locator(selector).innerText(), banned)).toEqual([]);
}
test.setTimeout(120000);
async function visit(page: Page) {
  const url = process.env.LEARN_RIG_E2E_URL;
  if (!url) throw new Error("Missing serve URL");
  await page.goto(url);
  const course = page.getByTestId("rig-card").getByRole("link", { name: "AWS architecture" });
  await expect(course).toBeVisible();
  return new URL((await course.getAttribute("href")) ?? "", page.url()).href;
}
async function earnLevel(page: Page, course: string) {
  let earned = false;
  await page.route("**/api/today", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    if (earned)
      Object.assign(data.summary, { xp: 100, level: 2, levelStartXp: 100, nextLevelXp: 300 });
    await route.fulfill({ response, json: data });
  });
  await page.goto(course + "/topics/vpc-basics/0");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("learn-rig:seen-level")))
    .toBe("1");
  await page.locator("[data-beat]").last().scrollIntoViewIfNeeded();
  const question = page.locator('[data-pattern="follow-up-question"]').first();
  await question.getByRole("radio").first().click();
  earned = true;
  await question.getByRole("button", { name: "Check answer" }).click();
}
for (const colorScheme of ["light", "dark"] as const)
  test("celebrates a rank once after answering a question in " + colorScheme, async ({ page }) => {
    const stop = await startSmokeServer();
    try {
      await page.emulateMedia({ colorScheme });
      await earnLevel(page, await visit(page));
      const dialog = page.getByRole("dialog", { name: "Your Seed became a Sprout" });
      await expect(dialog).toBeVisible();
      await audit(page, "dialog[open]");
      await dialog.getByRole("button", { name: "Keep going" }).click();
      await expect(dialog).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId("journey-chip")).toHaveAccessibleName(/Sprout/);
      await expect(dialog).toHaveCount(0);
    } finally {
      await stop();
    }
  });

const still = async (page: Page) => {
  const motion = await page
    .locator('header *,[data-pattern="rank-character"] *,[data-pattern="codex-card"] *, .lr-ring')
    .evaluateAll((nodes) =>
      nodes.map((n) => getComputedStyle(n).animationName).filter((name) => name !== "none"),
    );
  expect(motion).toEqual([]);
};
for (const colorScheme of ["light", "dark"] as const)
  test("Journey, stickers and finite motion in " + colorScheme, async ({ page }) => {
    const stop = await startSmokeServer();
    try {
      await page.emulateMedia({ colorScheme });
      const course = await visit(page);
      const chip = page.getByTestId("journey-chip");
      await chip.click();
      await expect(page.getByRole("heading", { name: "You're a Seed" })).toBeVisible();
      await expect(page.getByRole("img", { name: /Level 1:.*XP/ })).toBeVisible();
      await expect(page.locator('[aria-current="step"]')).toContainText("Seed");
      await expect(page.locator('[aria-current="date"]')).toHaveCount(1);
      await expect(page.getByRole("heading", { name: /Today's goals/ })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: /Sticker book · AWS architecture/ }),
      ).toBeVisible();
      await expect(page.locator('#stickers [data-pattern="codex-card"]').first()).toBeVisible();
      expect(await chip.evaluate((n) => n.getAnimations({ subtree: true }).length)).toBe(0);
      await page.getByRole("button", { name: "Cheer your Seed on" }).click();
      await expect(page.getByText("1 cheer")).toBeVisible();
      expect(
        await page
          .locator("*")
          .evaluateAll((nodes) =>
            nodes.some((n) => getComputedStyle(n).animationIterationCount.includes("infinite")),
          ),
      ).toBe(false);
      expect(
        await page.evaluate(async () => {
          const animations = document.getAnimations();
          if (animations.some((a) => Number(a.effect?.getComputedTiming().endTime) > 5000))
            return false;
          return Promise.race([
            Promise.allSettled(animations.map((a) => a.finished)).then(() => true),
            new Promise((resolve) => setTimeout(() => resolve(false), 6000)),
          ]);
        }),
      ).toBe(true);
      await audit(page, "main");
      await page.getByRole("button", { name: /Networking at a glance/ }).click();
      await expect(page).toHaveURL(/topics\//);
      await page.goto(course);
      await page.getByRole("link", { name: /Sticker book/ }).click();
      await expect(page).toHaveURL(/journey\?course=.+#stickers$/);
      const target = page.url();
      await page.goto(course + "/stickers");
      await expect(page).toHaveURL(target);
      await expect(page.locator("#stickers")).toBeInViewport();
      await page.emulateMedia({ reducedMotion: "reduce" });
      await still(page);
    } finally {
      await stop();
    }
  });
test("game elements off records a gain silently", async ({ page }) => {
  const stop = await startSmokeServer();
  try {
    const course = await visit(page);
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Search" }).fill("turn off game");
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-calm", "true");
    await earnLevel(page, course);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("learn-rig:seen-level")))
      .toBe("2");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("link", { name: "Your journey", exact: true }).click();
    await expect(page.getByText("Best streak")).toBeVisible();
    await expect(page.locator('[data-pattern="rank-character"],#stickers')).toHaveCount(0);
    await still(page);
  } finally {
    await stop();
  }
});
