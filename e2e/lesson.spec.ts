import { expect, type Page, test } from "@playwright/test";
import startSmokeServer from "./serve-setup.js";

/**
 * The lesson page (FEAT-019): its stages, Learn more deep links, the lesson mode setting, the
 * narrow layout and motion rules. Each test runs on its own server so progress starts empty.
 */
const rigTitle = "AWS architecture";
const right =
  /Exactly one|A route to an internet gateway in its route table|It spans every Availability Zone in its region|Its IPv4 range in CIDR notation/;

async function withServer(run: (url: string) => Promise<void>) {
  const previous = process.env.LEARN_RIG_E2E_URL;
  const stop = await startSmokeServer();
  try {
    const url = process.env.LEARN_RIG_E2E_URL;
    if (!url) throw new Error("rig serve did not return a URL");
    await run(url);
  } finally {
    await stop();
    if (previous !== undefined) process.env.LEARN_RIG_E2E_URL = previous;
  }
}

function browserErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** The served URL with another path; its query keeps the session. */
function at(url: string, path: string) {
  const target = new URL(url);
  target.pathname = path;
  return target.href;
}

/** Opens the course from Home and returns its address without query or hash. */
async function openCourse(page: Page, url: string) {
  await page.goto(url);
  await page.getByTestId("rig-card").getByRole("link", { name: rigTitle }).click();
  await page.waitForURL(/\/courses\//);
  return page.url().split(/[?#]/)[0] ?? "";
}

async function openTopic(page: Page, url: string, topic: string) {
  const course = await openCourse(page, url);
  await page.goto(`${course}/topics/${topic}/0`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return course;
}

/** Counts calls to the View Transitions API, which Chromium supports. */
async function countViewTransitions(page: Page) {
  await page.addInitScript(() => {
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    (window as unknown as { transitions: number }).transitions = 0;
    document.startViewTransition = ((update: () => void) => {
      (window as unknown as { transitions: number }).transitions++;
      return start(update);
    }) as typeof document.startViewTransition;
  });
  return () => page.evaluate(() => (window as unknown as { transitions: number }).transitions);
}

test("follows a lesson from the quick guess to the next topic", async ({ page }) => {
  test.setTimeout(60_000);
  await withServer(async (url) => {
    const errors = browserErrors(page);
    const transitions = await countViewTransitions(page);
    await page.goto(url);
    await page
      .getByTestId("how-it-works")
      .getByRole("link", { name: /first lesson/ })
      .click();
    const title = page.getByRole("heading", { level: 1 });
    const first = await title.textContent();
    const stepper = page.getByRole("navigation", { name: "Lesson progress" });
    await expect(stepper.locator('[aria-current="step"]')).toHaveText("Quick guess");
    await page.getByRole("button", { name: "Show the answer" }).first().click();

    const check = page.getByRole("region", { name: "Check yourself" });
    await check.scrollIntoViewIfNeeded();
    await expect(stepper.locator('[aria-current="step"]')).toHaveText(/Check yourself|Next topic/);
    await expect(stepper.getByRole("link", { name: "Quick guess, done" })).toBeVisible();
    const card = check.locator('[data-pattern="follow-up-question"]').first();
    await card.getByRole("radio", { name: right }).click();
    await card.getByRole("button", { name: "Check answer" }).click();
    await expect(card).toHaveAttribute("data-status", "correct");
    await expect(check.getByText(/^1 of \d+ answered$/)).toBeVisible();

    const next = page.locator('[data-pattern="next-topic-card"]');
    await expect(next).toContainText("Next topic");
    await next.click();
    await expect(title).not.toHaveText(first ?? "");
    await expect(stepper.locator('[aria-current="step"]')).toHaveText(/Quick guess|Learn/);
    expect(await transitions()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
});

test("opens Learn more sections from search and Course tools", async ({ page }) => {
  test.setTimeout(60_000);
  await withServer(async (url) => {
    const errors = browserErrors(page);
    await openTopic(page, url, "vpc-basics");

    // A cheat-sheet search result opens Learn more › Cheat sheet.
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Search" }).fill("CIDR");
    const sheet = page.getByRole("option").filter({ hasText: "Cheat sheet" }).first();
    await expect(sheet).toBeVisible();
    await sheet.click();
    await expect(page).toHaveURL(/\?panel=cheatsheet/);
    await expect(page.locator("details#cheatsheet")).toHaveAttribute("open", "");
    await expect(page.locator("details#sources")).not.toHaveAttribute("open", "");

    // A comparison report links back to Compare with, open.
    await page.locator("details#bridge > summary").click();
    await page.getByRole("combobox", { name: "Explain with" }).click();
    await page.getByRole("option", { name: "Compare with Azure" }).click();
    const table = page.locator("#bridge").getByRole("table");
    await expect(table).toBeVisible();
    await table.getByRole("button", { name: "Report a problem" }).first().click();
    const report = page.getByRole("dialog", { name: "Report a problem" });
    await report.getByRole("radio", { name: "Unclear" }).click();
    await report.getByRole("button", { name: "Send report" }).click();
    await expect(report).toBeHidden();
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: rigTitle })
      .click();
    await page.getByRole("link", { name: "Course tools", exact: true }).click();
    await page.locator('a[href*="#bridge"]').first().click();
    await expect(page).toHaveURL(/#bridge$/);
    await expect(page.locator("details#bridge")).toHaveAttribute("open", "");
    expect(errors).toEqual([]);
  });
});

test("keeps one step at a time across browsers once chosen in Settings", async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  await withServer(async (url) => {
    const errors = browserErrors(page);
    await page.goto(at(url, "/settings"));
    await page.getByRole("radio", { name: "One at a time" }).click();
    await expect(page.getByRole("radio", { name: "One at a time" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await openTopic(page, url, "vpc-basics");
    await expect(page.locator("[data-beat]")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Next" })).toBeVisible();

    const fresh = await browser.newContext();
    try {
      const other = await fresh.newPage();
      await openTopic(other, url, "vpc-basics");
      await expect(other.locator("[data-beat]")).toHaveCount(1);
      await expect(other.getByRole("button", { name: "Next" })).toBeVisible();
    } finally {
      await fresh.close();
    }
    expect(errors).toEqual([]);
  });
});

test("fits a narrow screen without sideways scrolling", async ({ page }) => {
  await withServer(async (url) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await openTopic(page, url, "vpc-basics");
    await expect(page.getByRole("navigation", { name: "Lesson progress" })).toBeVisible();
    await page.locator("details#sources > summary").click();
    await expect(page.locator("details#sources")).toHaveAttribute("open", "");
    const fits = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await fits()).toBe(true);
    await page
      .locator("[data-beat]")
      .first()
      .getByRole("button", { name: /^Source/ })
      .click();
    expect(await fits()).toBe(true);
  });
});

const motionCases = [
  { name: "game elements off", calm: true, reduce: false },
  { name: "reduced motion", calm: false, reduce: true },
] as const;

for (const motion of motionCases) {
  test(`stops lesson and replay motion with ${motion.name}`, async ({ page }) => {
    test.setTimeout(60_000);
    await withServer(async (url) => {
      const transitions = await countViewTransitions(page);
      if (motion.reduce) await page.emulateMedia({ reducedMotion: "reduce" });
      if (motion.calm) {
        await page.goto(at(url, "/settings"));
        await page.getByRole("switch", { name: "Game elements" }).click();
        await expect(page.locator("html")).toHaveAttribute("data-calm", "true");
      }
      const course = await openCourse(page, url);
      await page.getByRole("radio", { name: "List", exact: true }).click();
      await page.locator('section[id^="chapter-"] li a').first().click();
      await expect(page.getByRole("navigation", { name: "Lesson progress" })).toBeVisible();
      expect(await transitions()).toBe(0);

      await page.getByRole("button", { name: "Show the answer" }).first().click();
      const stopped = (selector: string) =>
        page
          .locator(selector)
          .evaluateAll((elements) =>
            elements.every((element) => getComputedStyle(element).animationName === "none"),
          );
      expect(await stopped("[data-beat]")).toBe(true);
      expect(await stopped('[data-pattern="hunch-prompt"] *')).toBe(true);

      await page.goto(`${course}/topics/vpc-basics/0/replay`);
      await page.getByRole("button", { name: "Start" }).click();
      expect(await stopped("main *")).toBe(true);
    });
  });
}

test("runs no endless animation on the lesson and replay pages", async ({ page }) => {
  test.setTimeout(60_000);
  await withServer(async (url) => {
    const course = await openTopic(page, url, "vpc-basics");
    const endless = () =>
      page
        .locator("main *")
        .evaluateAll(
          (elements) =>
            elements.filter((element) =>
              getComputedStyle(element).animationIterationCount.includes("infinite"),
            ).length,
        );
    expect(await endless()).toBe(0);
    await page.goto(`${course}/topics/vpc-basics/0/replay`);
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByRole("region", { name: "Scores" })).toBeVisible();
    expect(await endless()).toBe(0);
  });
});
