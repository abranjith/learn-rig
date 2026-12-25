import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { execa } from "execa";
import { findBannedTerms } from "../scripts/checks/match-vocabulary.ts";
import { audit } from "./audit.js";
import startSmokeServer from "./serve-setup.js";

function shellUrl() {
  const url = process.env.LEARN_RIG_E2E_URL;
  if (!url) throw new Error("rig serve did not return a URL");
  return url;
}

const rigTitle = "AWS architecture";

async function withIsolatedServer(run: (url: string) => Promise<void>) {
  const previousServer = process.env.LEARN_RIG_E2E_URL;
  const stop = await startSmokeServer();
  try {
    await run(shellUrl());
  } finally {
    await stop();
    if (previousServer !== undefined) process.env.LEARN_RIG_E2E_URL = previousServer;
  }
}

/** Settings, Activity and the theme live in the header's "Settings and more" menu. */
async function openMenuItem(page: Page, name: string) {
  await page.getByRole("banner").getByRole("button", { name: "Settings and more" }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

/** The XP total on Review, which replaced the header's XP text. */
const reviewXp = (page: Page) => page.getByRole("main").locator('[data-pattern="xp-counter"]');

/** Scrolls past a lesson's last step, which records the read, and waits for the server. */
async function readLesson(page: Page) {
  const recorded = page.waitForResponse(
    (response) => response.url().endsWith("/read") && response.request().method() === "POST",
  );
  await page.locator("[data-beat]").last().scrollIntoViewIfNeeded();
  await recorded;
}

function browserErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test("reads from the map, checks sources and diagrams, and switches depth", async ({ page }) => {
  const errors = browserErrors(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(shellUrl());
  await expect(page.getByTestId("rig-card")).toHaveCount(3);
  await page.getByTestId("rig-card").getByRole("link", { name: rigTitle }).click();
  const map = page.getByRole("region", { name: "Course map" });
  await expect(map.locator("[data-topic]")).toHaveCount(7);
  await page.getByRole("radio", { name: "List", exact: true }).click();
  await expect(page.locator('section[id^="chapter-"] li')).toHaveCount(7);
  await page.getByRole("radio", { name: "Map", exact: true }).click();
  await map.locator('[data-topic="subnets-and-routing"]').click();
  await page.locator("#peek-action").click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Subnets and route tables" }),
  ).toBeVisible();
  const stepper = page.getByRole("navigation", { name: "Lesson progress" });
  await expect(stepper.locator('[aria-current="step"]')).toHaveText("Quick guess");
  await expect(page.getByText(/Can a server in it download updates/)).toBeVisible();
  await page.getByRole("button", { name: "Show the answer" }).click();
  await expect(page.getByText(/Not directly/)).toBeVisible();
  await expect(page.getByText(/Servers are always launched/)).toBeVisible();
  await expect(page.getByRole("img", { name: "flowchart LR" }).locator("svg")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Scroll" })).toHaveCount(0);
  await expect(page.getByText(/\[1\]|unsourced/)).toHaveCount(0);

  // A step's source card: Escape returns focus; See all sources opens Learn more.
  const source = page
    .locator("[data-beat]")
    .first()
    .getByRole("button", { name: /^Source 1:/ });
  await source.click();
  const card = page.getByRole("dialog", { name: /^Source 1:/ });
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(source).toBeFocused();
  await source.click();
  await card.getByRole("button", { name: "See all sources" }).click();
  await expect(page.locator("details#sources")).toHaveAttribute("open", "");

  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: rigTitle })
    .click();
  await map.locator('[data-topic="vpc-basics"]').click();
  await page.locator("#peek-action").click();
  await page.locator("details#cheatsheet > summary").click();
  await expect(
    page.locator("details#cheatsheet").getByText("CIDR block", { exact: true }),
  ).toBeVisible();

  await page.locator("details#cheatsheet > summary").click();
  await expect(page.locator("details#cheatsheet")).not.toHaveAttribute("open", "");

  // Go deeper opens the next depth on its own page; Back returns to the first depth.
  const go = page.getByRole("link", { name: /^Go deeper/ });
  await go.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  expect(before).toBeGreaterThan(0);
  await go.click();
  await expect(page).toHaveURL(/\/1$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  const depth = page.getByRole("navigation", { name: "Depth" });
  await expect(depth.getByRole("link", { name: "Working knowledge" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText(/Can a server in it download updates/)).toHaveCount(0);
  await depth.getByRole("link", { name: "Overview" }).click();
  await expect(page).toHaveURL(/\/0$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/1$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/0$/);
  await expect
    .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - before))
    .toBeLessThan(3);
  expect(errors).toEqual([]);
});

test("shows active bridges and versioned issue reports, then finds another rig via search", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await withIsolatedServer(async (url) => {
    const errors = browserErrors(page);
    await page.goto(url);
    await page.getByTestId("rig-card").getByRole("link", { name: rigTitle }).click();
    const map = page.getByRole("region", { name: "Course map" });
    await map.locator('[data-topic="vpc-basics"]').click();
    await page.locator("#peek-action").click();
    await page.locator("details#bridge > summary").click();
    const bridge = page.getByRole("combobox", { name: "Explain with" });
    await bridge.click();
    await page.getByRole("option", { name: "Compare with Azure" }).click();
    await expect(page.locator("#bridge").getByRole("table")).toBeVisible();
    await expect(page.locator("#bridge").getByText("Where this breaks")).toBeVisible();
    await expect(page.locator("details#bridge > summary")).toContainText("Compare with Azure");
    await page
      .locator("[data-beat]")
      .first()
      .getByRole("button", { name: "Report a problem with step 1" })
      .click();
    const report = page.getByRole("dialog", { name: "Report a problem" });
    await report.getByRole("radio", { name: "Unclear" }).click();
    await report.getByRole("textbox", { name: "Note" }).fill("Please clarify the first example.");
    await report.getByRole("button", { name: "Send report" }).click();
    await expect(report).toBeHidden();
    await expect(
      page.locator("[data-beat]").first().getByText("Reported", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: rigTitle })
      .click();
    await page.getByRole("link", { name: "Course tools", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Reports (1)" })).toBeVisible();
    await expect(page.getByText("Please clarify the first example.")).toBeVisible();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(page.getByRole("heading", { name: /Reports/ })).toBeHidden();

    await page.keyboard.press("Control+k");
    const search = page.getByRole("combobox", { name: "Search" });
    await search.fill("estar");
    // Lessons arrive from the server after the typed text settles.
    await expect(page.getByRole("option").first()).toContainText(/estar|ser/i);
    await search.press("Enter");
    await expect(page).toHaveURL(
      /\/topics\/(?:ser-estar-overview|estar-uses|ser-uses)(?:\/\d)?(?:\?|#|$)/,
    );
    await page.keyboard.press("Control+k");
    await search.fill("medico");
    await expect(page.getByRole("option").first().locator("mark").first()).toHaveText(/médico/i);
    await search.press("Enter");
    await expect(page).toHaveURL(/\/topics\/ser-uses\/0/);
    expect(errors).toEqual([]);
  });
});

test("persists dark and calm settings across reloads", async ({ page }) => {
  await withIsolatedServer(async (url) => {
    const errors = browserErrors(page);
    await page.goto(url);
    await openMenuItem(page, "Settings");
    await page.getByRole("radio", { name: "Graphite" }).click();
    await page.getByRole("switch", { name: "Game elements" }).click();
    await expect
      .poll(() =>
        page.evaluate(() => JSON.parse(localStorage.getItem("learn-rig.appearance") ?? "null")),
      )
      .toEqual({ theme: "dark", calm: true });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveAttribute("data-calm", "true");
    expect(
      await page
        .locator("html")
        .evaluate((html) =>
          Number.parseFloat(getComputedStyle(html).getPropertyValue("--lr-duration-base")),
        ),
    ).toBe(0);
    expect(errors).toEqual([]);
  });
});

test("registers a folder, approves its plan, and keeps its files on removal", async ({ page }) => {
  test.setTimeout(60_000);
  const folder = await mkdtemp(join(tmpdir(), "learn-rig-library-e2e-"));
  const title = "Temporary proposal";
  try {
    await cp(new URL("../fixtures/rigs/spanish-mini/", import.meta.url), folder, {
      recursive: true,
    });
    const manifest = join(folder, "rig.yaml");
    await writeFile(
      manifest,
      (await readFile(manifest, "utf8"))
        .replace(/^uuid:.*$/m, "uuid: 00000000-0000-4000-8000-000000000099")
        .replace(/^id:.*$/m, "id: temporary-proposal")
        .replace(/^title:.*$/m, `title: ${title}`),
    );
    const curriculum = join(folder, "curriculum.yaml");
    await writeFile(
      curriculum,
      (await readFile(curriculum, "utf8")).replace(/^status:.*$/m, "status: proposed"),
    );
    await execa("git", ["init", "--quiet"], { cwd: folder });
    await execa("git", ["config", "user.name", "learn-rig e2e"], { cwd: folder });
    await execa("git", ["config", "user.email", "e2e@example.org"], { cwd: folder });
    await execa("git", ["add", "."], { cwd: folder });
    await execa("git", ["commit", "--quiet", "-m", "Create fixture proposal"], { cwd: folder });

    await withIsolatedServer(async (url) => {
      const errors = browserErrors(page);
      await page.goto(url);
      await page.getByRole("button", { name: "Add a course" }).click();
      const add = page.getByRole("dialog", { name: "Add a course" });
      // A test can't use the system's folder window, so this gives its answer. The rest is real.
      let picked = join(folder, "..");
      await page.route("**/api/folder-picker", (route) =>
        route.fulfill({ json: { status: "picked", path: picked } }),
      );
      const choose = add.getByRole("button", { name: "Add a folder" });
      await choose.click();
      await expect(add.getByRole("alert")).toContainText("There is no course in this folder.");
      // The browser reports the refused folder, and nothing else may go wrong.
      await expect.poll(() => errors.splice(0)).toEqual([expect.stringContaining("status of 422")]);
      await audit(page, "[role=dialog]");
      await page.screenshot({ path: test.info().outputPath("add-course.png") });
      picked = folder;
      await choose.click();
      const card = page.getByTestId("rig-card").filter({ hasText: title });
      // Adding a folder checks the whole course, which is slow while other specs build theirs.
      await expect(card.getByText("Added", { exact: true })).toBeVisible({ timeout: 20_000 });
      await card.getByRole("link", { name: title }).click();
      await page.getByRole("link", { name: "Review the plan" }).click();
      await expect(page).toHaveURL(/\/plan$/);
      await expect(
        page.getByRole("heading", { level: 1, name: `Plan for ${title}` }),
      ).toBeVisible();
      const state = page.getByTestId("plan-state");
      await expect(state).toHaveText("Draft");
      // This course was made without research, so nothing says which topics lack a source.
      await expect(page.getByText("No sources planned yet")).toBeVisible();
      await expect(page.getByText("has no source yet")).toHaveCount(0);
      await page.getByRole("button", { name: "Approve and build" }).click();
      await expect(page.getByText("Your course is ready.", { exact: true })).toBeVisible({
        timeout: 30_000,
      });
      await expect(state).toHaveText("Complete");
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "Home" })
        .click();
      await card.getByRole("button", { name: `Options for ${title}` }).click();
      await page.getByRole("menuitem", { name: "Remove course" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Remove course" }).click();
      await expect(card.getByText("Removed", { exact: true })).toBeVisible();
      expect(await readFile(curriculum, "utf8")).toMatch(/^status: approved/m);
      expect(errors).toEqual([]);
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("answers follow-up questions, reports one, reviews, resets and tracks progress", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const right: Record<string, string> = {
    "Which statement about a VPC's reach is true?":
      "It spans every Availability Zone in its region",
    "What do you choose when you create a VPC?": "Its IPv4 range in CIDR notation",
  };
  const wrong: Record<string, string> = {
    "Which statement about a VPC's reach is true?": "It spans every region in the account",
    "What do you choose when you create a VPC?": "Its Availability Zone",
  };
  await withIsolatedServer(async (url) => {
    const errors = browserErrors(page);
    const header = page.getByRole("navigation", { name: "Main navigation" });
    await page.goto(url);
    await page.getByTestId("rig-card").getByRole("link", { name: rigTitle }).click();
    const map = page.getByRole("region", { name: "Course map" });
    await map.locator('[data-topic="vpc-basics"]').click();
    await page.locator("#peek-action").click();

    // Read and answer.
    await readLesson(page);
    const questions = page.getByRole("region", { name: "Check yourself" });
    const cards = questions.locator("[data-pattern='follow-up-question']");
    await expect(cards).toHaveCount(2);
    const prompts = Object.keys(right);
    const [first, second] = [cards.nth(0), cards.nth(1)];
    const promptOf = async (card: typeof first) => {
      const text = await card.textContent();
      const prompt = prompts.find((candidate) => text?.includes(candidate));
      if (!prompt) throw new Error(`Unknown question: ${text}`);
      return prompt;
    };
    const rightPrompt = await promptOf(first);
    const wrongPrompt = await promptOf(second);
    await first.getByRole("radio", { name: new RegExp(right[rightPrompt] ?? "") }).click();
    await first.getByRole("button", { name: "Check answer" }).click();
    await expect(first.getByText("+10 XP")).toBeVisible();
    await second.getByRole("radio", { name: new RegExp(wrong[wrongPrompt] ?? "") }).click();
    await second.getByRole("button", { name: "Check answer" }).click();
    await expect(second.getByText("Not quite")).toBeVisible();

    // Report the wrong-answered question.
    await second.getByRole("button", { name: "Report a problem with this question" }).click();
    const report = page.getByRole("dialog", { name: "Report a problem" });
    await report.getByRole("radio", { name: "Unclear" }).click();
    await report.getByRole("button", { name: "Send report" }).click();
    await expect(report).toBeHidden();
    await expect(second.getByText(/^Reported/)).toBeVisible();

    // Mastery and the flag list on the rig home.
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: rigTitle })
      .click();

    await expect(
      map.getByRole("button", { name: /Virtual private clouds,/ }).getByText("Read"),
    ).toBeVisible();

    await page.getByRole("link", { name: "Course tools", exact: true }).click();
    await expect(page.getByText(wrongPrompt)).toBeVisible();
    // Today and a review run. The read quest may require a second layer today.
    await header.getByRole("link", { name: /Review/ }).click();
    await expect(page.getByText("2 cards due, including 1 new")).toBeVisible();
    await expect(reviewXp(page)).toHaveText(/^(10|25) XP$/);
    const beforeReview = Number.parseInt((await reviewXp(page).textContent()) ?? "", 10);
    await page.getByRole("button", { name: "Start review" }).click();
    await expect(page.getByText("Card 1 of 2")).toBeVisible();
    await page.getByRole("radio", { name: new RegExp(right[rightPrompt] ?? "") }).click();
    await page.getByRole("button", { name: "Check answer" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText("Card 2 of 2")).toBeVisible();
    await page.getByRole("button", { name: "Show answer" }).click();
    await page.keyboard.press("3");
    await page.getByRole("button", { name: "Finish" }).click();
    await expect(page.getByRole("heading", { name: "Review finished" })).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Review finished" }).getByText("+12 XP"),
    ).toBeVisible();
    await page.goto(new URL("/review", url).href);
    await expect(reviewXp(page)).toHaveText(`${beforeReview + 12} XP`);

    // Reset and practise: no XP the second time.
    await page.goto(url);
    await page.getByTestId("rig-card").getByRole("link", { name: rigTitle }).click();
    await map.locator('[data-topic="vpc-basics"]').click();
    await page.locator("#peek-action").click();
    await readLesson(page);
    await questions.getByRole("button", { name: "Reset questions" }).click();
    await expect(cards).toHaveCount(1);
    await cards
      .first()
      .getByRole("radio", { name: new RegExp(right[rightPrompt] ?? "") })
      .click();
    await cards.first().getByRole("button", { name: "Check answer" }).click();
    await expect(cards.first().getByText("Practice: no XP")).toBeVisible();
    await header.getByRole("link", { name: /Review/ }).click();
    await expect(reviewXp(page)).toHaveText(`${beforeReview + 12} XP`);

    // Profile, then calm mode.
    const banner = page.getByRole("banner");
    await banner.getByRole("link", { name: /^Your journey: Seed, 1-day streak/ }).click();
    await expect(page.getByText("Level 1", { exact: true })).toBeVisible();
    await expect(page.getByText("1 day", { exact: true }).first()).toBeVisible();
    await openMenuItem(page, "Settings");
    await page.getByRole("switch", { name: "Game elements" }).click();
    await expect(banner.getByTestId("journey-streak")).toHaveCount(0);
    await header.getByRole("link", { name: /Review/ }).click();
    await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeVisible();
    await expect(reviewXp(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test("Back skips a course bookmark", async ({ page }) => {
  await page.goto(shellUrl());
  const href = await page
    .getByTestId("rig-card")
    .getByRole("link", { name: rigTitle })
    .getAttribute("href");
  if (!href) throw new Error("Missing course link");
  await page.goto(new URL(href.replace("/courses/", "/rigs/"), shellUrl()).href);
  await expect(page).toHaveURL(new URL(href, shellUrl()).href);
  await page.goBack();
  await expect(page.getByTestId("rig-card")).toHaveCount(3);
});
test("bookmarks preserve the session, filters and depth", async ({ page }) => {
  const printed = new URL(shellUrl());
  printed.pathname = "/today";
  await page.goto(printed.href);
  await expect(page).toHaveURL(new URL("/review", printed).href);
  await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Home", exact: true }).click();
  const course = await page
    .getByTestId("rig-card")
    .getByRole("link", { name: rigTitle })
    .getAttribute("href");
  if (!course) throw new Error("Missing course link");
  const old = course.replace("/courses/", "/rigs/");
  for (const [from, to] of [
    [old, course],
    [`${old}/nodes/vpc-basics/L0`, `${course}/topics/vpc-basics/0`],
    ["/profile", "/journey"],
    ["/jobs", "/activity"],
    [
      `/jobs?rig=${course.split("/").at(-1)}&decision=kept#history`,
      `/activity?course=${course.split("/").at(-1)}&decision=kept#history`,
    ],
  ] as const) {
    await page.goto(new URL(from, printed).href);
    await expect(page).toHaveURL(new URL(to, printed).href);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  }
});
test("shell pages use plain words", async ({ page }) => {
  const { banned } = JSON.parse(await readFile("scripts/checks/config/vocabulary.json", "utf8"));
  await page.goto(shellUrl());
  const link = page.getByTestId("rig-card").getByRole("link", { name: rigTitle });
  const course = await link.getAttribute("href");
  if (!course) throw new Error("Missing course link");
  const pages = [
    ["/", /^(Welcome\. Let's start learning\.|Pick up where you left off)$/],
    ["/search?q=review", 'Results for "review"'],
    [course, rigTitle],
    [`${course}?view=list`, rigTitle],
    [`${course}/tools`, "Course tools"],
    [`${course}/topics/vpc-basics/0`, "Virtual private clouds"],
    [
      `${course}/topics/vpc-basics/0/replay`,
      /^(Beat your best|Practise again) · Virtual private clouds$/,
    ],
    ["/review", "Review"],
    [`${course}/challenges`, "Challenges"],
    [`${course}/stickers`, /You\x27re a/],
    ["/journey", /You\x27re a/],
    ["/activity", "Activity"],
    ["/settings", "Settings"],
  ] as const;
  const visibleText = () =>
    page.locator("body").evaluate((body) => {
      const terminal = body.querySelector<HTMLElement>("[data-terminal]");
      if (terminal) terminal.hidden = true;
      // biome-ignore lint/performance/useDomNodeTextContent: Only visible text belongs in this check.
      return document.body.innerText;
    });
  for (const [path, title] of pages) {
    await page.goto(new URL(path, shellUrl()).href);
    await expect(
      page.getByRole("heading", { level: 1, name: title, exact: typeof title === "string" }),
    ).toBeVisible();

    if (path.endsWith("/topics/vpc-basics/0")) {
      await expect(page.getByText("Quick guess").first()).toBeVisible();
      // Learn more, every section open at once.
      await expect(page.locator("details#sources")).toHaveCount(1);
      await page.locator("details").evaluateAll((sections) => {
        for (const section of sections as HTMLDetailsElement[]) {
          section.removeAttribute("name");
          section.open = true;
        }
      });
    }
    await expect(page.locator("main [aria-label^=Loading]")).toHaveCount(0);
    const text = await visibleText();
    expect.soft(findBannedTerms(text, banned), `${path}\n${text}`).toEqual([]);
  }
  // The open search dialog, with results from every group.
  await page.goto(shellUrl());
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search" }).fill("re");
  await expect(page.getByRole("option").first()).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Search everything" })).toBeVisible();
  const text = await visibleText();
  expect.soft(findBannedTerms(text, banned), `search dialog\n${text}`).toEqual([]);
});

test("the header has Home, Review and Activity, with the rest in Settings and more", async ({
  page,
}) => {
  const errors = browserErrors(page);
  await page.goto(shellUrl());
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav.getByRole("link")).toHaveText(["Home", /Review/, "Activity"]);
  await expect(page.getByRole("banner").getByRole("button", { name: /^Search/ })).toBeVisible();
  await openMenuItem(page, "Activity");
  await expect(page).toHaveURL(/\/activity$/);
  await expect(page.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible();
  await openMenuItem(page, "What words mean");
  await expect(page).toHaveURL(/\/words$/);
  await expect(page.getByRole("heading", { level: 1, name: "What words mean" })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const width of [320, 360])
  test(`the header and the words fit a phone ${width} pixels wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(shellUrl());
    await page.goto(new URL("/words", shellUrl()).href);
    await expect(page.getByRole("rowheader", { name: "Chapter", exact: true })).toBeVisible();
    const header = page.getByRole("banner");
    const nav = await header.getByRole("navigation", { name: "Main navigation" }).boundingBox();
    const chip = await header.getByRole("link", { name: /^Your journey/ }).boundingBox();
    if (!nav || !chip) throw new Error("not on the page");
    expect(nav.x + nav.width).toBeLessThanOrEqual(chip.x);
    // The words are hidden here, but still name the links.
    await expect(header.getByRole("link", { name: "Home", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

test("the header keeps its order, with a full search field on a wide window", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(shellUrl());
  const header = page.getByRole("banner");
  const search = header.locator('[data-slot="search-field"]');
  await expect(search).toBeVisible();
  const box = async (target: typeof search) => {
    const found = await target.boundingBox();
    if (!found) throw new Error("not on the page");
    return found;
  };
  const nav = await box(header.getByRole("navigation", { name: "Main navigation" }));
  const field = await box(search);
  const menu = await box(header.getByRole("button", { name: "Settings and more" }));
  expect(nav.x + nav.width).toBeLessThanOrEqual(field.x);
  expect(field.width).toBeGreaterThan(320);
  expect(field.x + field.width).toBeLessThanOrEqual(menu.x);
  // Controls look like controls: Tailwind leaves buttons with the arrow pointer.
  await expect(search).toHaveCSS("cursor", "pointer");
  await expect(page.getByRole("button", { name: "Add a course" }).first()).toHaveCSS(
    "cursor",
    "pointer",
  );
});

test("a first lesson from How it works, then Continue on Home", async ({ page }) => {
  test.setTimeout(60_000);
  await withIsolatedServer(async (url) => {
    const errors = browserErrors(page);
    await page.goto(url);
    await expect(
      page.getByRole("heading", { level: 1, name: "Welcome. Let's start learning." }),
    ).toBeVisible();
    const panel = page.getByTestId("how-it-works");
    await expect(panel.getByRole("listitem")).toHaveCount(3);
    await expect(page.getByTestId("continue-card")).toHaveCount(0);
    await panel.getByRole("link", { name: "Start your first lesson" }).click();
    await expect(page).toHaveURL(/\/topics\//);
    await readLesson(page);
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Home" })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Pick up where you left off" }),
    ).toBeVisible();
    const card = page.getByTestId("continue-card");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("how-it-works")).toHaveCount(0);
    const topic = await card.locator("h2").textContent();
    await card.getByRole("link").first().click();
    await expect(page.locator('[data-topic][aria-current="true"]')).toHaveAccessibleName(
      `${topic}, up next`,
    );
    expect(errors).toEqual([]);
  });
});

test("the walkthrough plays in a sandboxed frame under its own policy", async ({ page }) => {
  test.setTimeout(60_000);
  // Its own server: How it works shows only before the first lesson, which other tests read.
  await withIsolatedServer(async (url) => {
    const errors = browserErrors(page);
    const response = await page.request.get(new URL("/visuals/how-it-works/light.html", url).href);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-security-policy"]).toContain("sandbox allow-scripts");
    expect((await page.request.get(new URL("/visuals/missing.html", url).href)).status()).toBe(404);
    await page.goto(url);
    const panel = page.getByTestId("how-it-works");
    await panel.getByText("Watch how it works").click();
    const frame = panel.locator("iframe");
    await expect(frame).toHaveAttribute("sandbox", "allow-scripts");
    const body = frame.contentFrame().locator("body");
    await expect(body).not.toBeEmpty();
    await expect(body.getByRole("heading", { level: 1 })).toHaveText("How learning works here");
    await expect(frame.contentFrame().locator('main a[target="_blank"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test("search runs actions, explains words and opens all results by keyboard", async ({ page }) => {
  test.setTimeout(60_000);
  await withIsolatedServer(async (url) => {
    const errors = browserErrors(page);
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(url);
    const html = page.locator("html");
    const dialog = page.getByRole("dialog", { name: "Search everything" });
    const input = page.getByRole("combobox", { name: "Search" });
    await expect(html).toHaveAttribute("data-theme", "light");

    // An action: "/" opens search, Enter runs the top result.
    await page.locator("body").press("/");
    await expect(dialog).toBeVisible();
    await expect(input).toBeFocused();
    await page.keyboard.type("graphite");
    await expect(page.getByRole("option").first()).toContainText("Switch to Graphite");
    await page.keyboard.press("Enter");
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(dialog).toBeHidden();

    // A word: the definition opens in the dialog; Escape closes it, then the dialog.
    await page.keyboard.press("Control+k");
    await expect(input).toBeFocused();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("chapter");
    await expect(page.getByRole("option").first()).toContainText("Chapter");
    await page.keyboard.press("Enter");
    const back = dialog.getByRole("button", { name: "Back" });
    await expect(dialog.getByRole("heading", { level: 2, name: "Chapter" })).toBeVisible();
    await expect(dialog.getByText("A group of related topics.")).toBeVisible();
    await expect(back).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(back).toBeHidden();
    await expect(input).toBeFocused();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Game elements off from search, then Undo from the toast.
    await page.keyboard.press("Control+k");
    await expect(input).toBeFocused();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("turn off game");
    await expect(page.getByRole("option").first()).toContainText("Turn off game elements");
    await page.keyboard.press("Enter");
    await expect(html).toHaveAttribute("data-calm", "true");
    const toast = page.locator("[data-slot=toast]").filter({ hasText: "Game elements off" });
    await expect(toast).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Press F8 to undo." })).toHaveText(
      "Game elements off Press F8 to undo.",
    );
    // F8 reaches Undo from anywhere; choosing it returns focus to where it was.
    const before = await page.evaluateHandle(() => document.activeElement);
    await page.keyboard.press("F8");
    await expect(toast.getByRole("button", { name: "Undo" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(html).not.toHaveAttribute("data-calm", "true");
    await expect(toast).toBeHidden();
    expect(await page.evaluate((element) => document.activeElement === element, before)).toBe(true);

    // See all results: the last option (the list loops), then Back.
    const home = page.url();
    await page.keyboard.press("Control+k");
    await expect(input).toBeFocused();
    await page.keyboard.press("Control+a");
    await page.keyboard.type("review");
    await expect(page.getByRole("option", { name: /See all results/ })).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("status")).toHaveCount(0);
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("option", { selected: true })).toContainText("See all results");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=review$/);
    await expect(
      page.getByRole("heading", { level: 1, name: 'Results for "review"' }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(home);
    expect(errors).toEqual([]);
  });
});

/** Elements whose animation is not `none`, and dialogs or toasts with a transition. */
const moving = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    for (const element of document.querySelectorAll("*")) {
      const style = getComputedStyle(element);
      const name = `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}`;
      if (style.animationName !== "none") found.push(`${name}: ${style.animationName}`);
      if (element.matches("dialog, [popover]")) {
        const durations = style.transitionDuration
          .split(",")
          .map((value) => Number.parseFloat(value));
        if (durations.some((value) => value > 0))
          found.push(`${name}: ${style.transitionDuration}`);
      }
    }
    return found;
  });

for (const mode of ["calm", "reduced motion"] as const) {
  test(`nothing moves on Home, in the header or in search with ${mode}`, async ({ page }) => {
    test.setTimeout(60_000);
    await withIsolatedServer(async (url) => {
      if (mode === "reduced motion") await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(url);
      await expect(page.getByTestId("rig-card").first()).toBeVisible();
      if (mode === "calm") {
        await page.keyboard.press("Control+k");
        await expect(page.getByRole("combobox", { name: "Search" })).toBeFocused();
        await page.keyboard.type("turn off game");
        await page.keyboard.press("Enter");
        await expect(page.locator("html")).toHaveAttribute("data-calm", "true");
        await expect(
          page.locator("[data-slot=toast]").filter({ hasText: "Game elements off" }),
        ).toBeVisible();
      }
      expect(await moving(page)).toEqual([]);
      await page.keyboard.press("Control+k");
      await page.getByRole("combobox", { name: "Search" }).fill("re");
      await expect(page.getByRole("option").first()).toBeVisible();
      expect(await moving(page)).toEqual([]);
    });
  });
}

async function openCourse(page: Page, url: string) {
  await page.goto(url);
  await page.getByTestId("rig-card").getByRole("link", { name: rigTitle }).click();
  await expect(page.locator("[data-topic]")).toHaveCount(7);
}
test("keyboard through the map, Back and List reload", async ({ page }) => {
  test.setTimeout(60000);
  await withIsolatedServer(async (url) => {
    await openCourse(page, url);
    const current = page.locator("[data-topic][aria-current=true]");
    await page.getByRole("radio", { name: "Map", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(current).toBeFocused();
    await expect(current).toHaveAccessibleName(/, up next$/);
    await page.keyboard.press("ArrowRight");
    await expect(current).toHaveAttribute("data-topic", "vpc-basics");
    await page.keyboard.press("ArrowDown");
    await expect(current).not.toHaveAttribute("data-topic", "vpc-basics");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    const action = page.getByRole("link", { name: "Start lesson" });
    await expect(action).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/topics\//);
    await page.goBack();
    await expect(current).toBeVisible();
    await page.getByRole("radio", { name: "List", exact: true }).click();
    await expect(page).toHaveURL(/\?view=list$/);
    await page.reload();
    await expect(page.locator('section[id^="chapter-"]')).toHaveCount(2);
    const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
    await page.goto(new URL(`?job=${id}`, page.url()).href);
    await expect(page).toHaveURL(new RegExp(`/tools\\?job=${id}$`));
  });
});
test("a narrow preview returns focus on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openCourse(page, shellUrl());
  const selected = page.locator("[data-topic][aria-current=true]");
  await selected.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(selected).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
test("searching for an operation opens confirmation and cancelling starts nothing", async ({
  page,
}) => {
  test.setTimeout(60000);
  await withIsolatedServer(async (url) => {
    await openCourse(page, url);
    const posts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/jobs")) posts.push(r.url());
    });
    for (const [query, name] of [
      ["next stage", "Write the next stage"],
      ["check sources", "Check sources again"],
    ] as const) {
      await page.keyboard.press("Control+k");
      const input = page.getByRole("combobox", { name: "Search" });
      await input.fill(query);
      const result = page.getByRole("option").filter({ hasText: `${name} · ${rigTitle}` });
      await expect(result).toBeVisible();
      await input.press("Enter");
      const dialog = page.getByRole("dialog", { name });
      await expect(dialog).toBeVisible();
      await expect(page).toHaveURL(/\/tools$/);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("region", { name: "Recent tasks" })).toHaveCount(0);
    }
    expect(posts).toEqual([]);
  });
});
for (const mode of ["calm", "reduce", "normal"] as const)
  test(`course motion in ${mode}`, async ({ page }) => {
    test.setTimeout(60000);
    await withIsolatedServer(async (url) => {
      await page.emulateMedia({ reducedMotion: mode === "reduce" ? "reduce" : "no-preference" });
      if (mode === "calm") {
        await page.goto(url);
        await openMenuItem(page, "Settings");
        await page.getByRole("switch", { name: "Game elements" }).click();
        await expect(page.locator("html")).toHaveAttribute("data-calm", "true");
      }
      await openCourse(page, url);
      await expect(page.locator("path[marker-end]").first()).toBeAttached();
      if (mode === "calm")
        await expect(page.getByRole("link", { name: /Sticker book/ })).toHaveCount(0);
      if (mode !== "normal")
        expect(
          await page
            .locator("main [data-topic],main path[marker-end],main details")
            .evaluateAll((els) => els.every((el) => getComputedStyle(el).animationName === "none")),
        ).toBe(true);
      expect(
        await page
          .locator("main *")
          .evaluateAll((els) =>
            els.some((el) => getComputedStyle(el).animationIterationCount.includes("infinite")),
          ),
      ).toBe(false);
    });
  });
