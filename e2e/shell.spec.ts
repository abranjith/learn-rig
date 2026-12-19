import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { execa } from "execa";
import startSmokeServer from "./serve-setup.js";

function shellUrl() {
  const url = process.env.LEARN_RIG_E2E_URL;
  if (!url) throw new Error("rig serve did not return a URL");
  return url;
}

const rigTitle = "AWS architecture (paper rig)";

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

function browserErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test("reads from the map, checks sources and diagrams, and restores reading position", async ({
  page,
}) => {
  const errors = browserErrors(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(shellUrl());
  await expect(page.getByTestId("rig-card")).toHaveCount(3);
  await page.getByRole("link", { name: rigTitle }).click();
  const map = page.getByRole("region", { name: "Concept map" });
  await expect(
    map.getByRole("button", { name: /written levels|Not yet discovered topic/ }),
  ).toHaveCount(7);
  await expect(page.getByRole("heading", { name: "Phase plan" })).toBeVisible();
  await page.getByRole("tab", { name: "Topics" }).click();
  await expect(page.getByRole("tabpanel").getByRole("link")).toHaveCount(7);
  await page.getByRole("tab", { name: "Map" }).click();
  await map.locator('[data-id="subnets-and-routing"]').getByRole("button").click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Subnets and route tables" }),
  ).toBeVisible();
  await expect(page.getByText(/Can a server in it download updates/)).toBeVisible();
  await page.getByRole("button", { name: "Reveal" }).click();
  await expect(page.getByText(/Not directly/)).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("img", { name: "flowchart LR" }).locator("svg")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText(/Servers are always launched/)).toBeVisible();
  await page
    .getByRole("region", { name: /Beat 1 of/ })
    .getByRole("button", { name: "Sources for this step: 1" })
    .click();
  await expect(page.getByRole("dialog", { name: "Sources" }).getByText("cited here")).toBeVisible();
  await page.keyboard.press("Escape");

  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("link", { name: rigTitle })
    .click();
  await map.locator('[data-id="vpc-basics"]').getByRole("button").click();
  await page.getByRole("button", { name: "Cheat sheet" }).click();
  await expect(
    page.getByRole("dialog", { name: "Cheat sheet" }).getByText("CIDR block"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "Scroll" }).click();
  const go = page.getByRole("link", { name: "Go deeper" });
  await go.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  expect(before).toBeGreaterThan(0);
  await go.click();
  await expect(page).toHaveURL(/\/L1$/);
  await expect(page.getByRole("heading", { name: "L1 · Working knowledge" })).toBeFocused();
  await expect(page.getByRole("button", { name: /L0 · Overview/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.goBack();
  await expect(page).toHaveURL(/\/L0$/);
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
    await page.getByRole("link", { name: rigTitle }).click();
    const map = page.getByRole("region", { name: "Concept map" });
    await map.locator('[data-id="vpc-basics"]').getByRole("button").click();
    const bridge = page.getByRole("combobox", { name: "Active bridge" });
    await bridge.click();
    await page.getByRole("option", { name: "Azure" }).click();
    await expect(page.locator("#bridge").getByRole("table")).toBeVisible();
    await expect(page.locator("#bridge").getByText("Where it breaks")).toBeVisible();
    await page
      .locator("[data-beat]")
      .first()
      .getByRole("button", { name: "Report an issue" })
      .click();
    const report = page.getByRole("dialog", { name: "Report an issue" });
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
    await expect(page.getByRole("heading", { name: "Reported issues (1)" })).toBeVisible();
    await expect(page.getByText("Please clarify the first example.")).toBeVisible();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(page.getByRole("heading", { name: /Reported issues/ })).toBeHidden();

    await page.keyboard.press("Control+k");
    const search = page.getByRole("combobox", { name: "Search rigs" });
    await search.fill("estar");
    await expect(page.getByRole("option").first()).toBeVisible();
    await search.press("Enter");
    await expect(page).toHaveURL(
      /\/nodes\/(?:ser-estar-overview|estar-uses|ser-uses)(?:\/L\d)?(?:\?|#|$)/,
    );
    await page.keyboard.press("Control+k");
    await search.fill("medico");
    await expect(page.getByRole("option").first().locator("mark").first()).toHaveText(/médico/i);
    await search.press("Enter");
    await expect(page).toHaveURL(/\/nodes\/ser-uses\/L0/);
    expect(errors).toEqual([]);
  });
});

test("persists dark and calm settings across reloads", async ({ page }) => {
  await withIsolatedServer(async (url) => {
    const errors = browserErrors(page);
    await page.goto(url);
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("radio", { name: "Graphite" }).click();
    await page.getByRole("switch", { name: "Calm mode" }).click();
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

test("registers a folder, approves its proposed topics, and keeps its files on removal", async ({
  page,
}) => {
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
      await page.getByRole("button", { name: "Add rig from folder" }).click();
      const add = page.getByRole("dialog", { name: "Add rig from folder" });
      await add.getByRole("textbox", { name: "Folder path" }).fill(folder);
      await add.getByRole("button", { name: "Add rig", exact: true }).click();
      const card = page.getByTestId("rig-card").filter({ hasText: title });
      await expect(card.getByText("Added", { exact: true })).toBeVisible();
      await card.getByRole("link", { name: title }).click();
      await expect(page.getByRole("tab", { name: "Topics" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await page.getByRole("button", { name: "Approve", exact: true }).click();
      await expect(
        page.locator('[data-pattern="job-status"]').getByText("Succeeded", { exact: true }),
      ).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("heading", { name: "Proposed topics" })).toBeHidden();
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "Library" })
        .click();
      await card.getByRole("button", { name: `Options for ${title}` }).click();
      await page.getByRole("menuitem", { name: "Remove from library" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Remove from library" }).click();
      await expect(card.getByText("unregistered", { exact: true })).toBeVisible();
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
    await page.getByRole("link", { name: rigTitle }).click();
    const map = page.getByRole("region", { name: "Concept map" });
    await map.locator('[data-id="vpc-basics"]').getByRole("button").click();

    // Read and answer.
    const finish = page.getByRole("button", { name: "Continue to questions" });
    while (!(await finish.isVisible())) await page.getByRole("button", { name: "Next" }).click();
    await finish.click();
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
    // The read quest may require a second layer today.
    await expect(header.getByText(/^(10|25) XP$/)).toBeVisible();
    const beforeReview = Number.parseInt(
      (await header.getByText(/^(10|25) XP$/).textContent()) ?? "",
      10,
    );

    // Report the wrong-answered question.
    await second.getByRole("button", { name: "Report an issue" }).click();
    const report = page.getByRole("dialog", { name: "Report an issue" });
    await report.getByRole("radio", { name: "Unclear" }).click();
    await report.getByRole("button", { name: "Send report" }).click();
    await expect(report).toBeHidden();
    await expect(second.getByText(/^Reported/)).toBeVisible();

    // Mastery and the flag list on the rig home.
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: rigTitle })
      .click();
    await expect(page.getByText(wrongPrompt)).toBeVisible();
    await expect(
      map.getByRole("button", { name: /Virtual private clouds, concept/ }).getByText("Studied"),
    ).toBeVisible();

    // Today and a review run.
    await header.getByRole("link", { name: /Today/ }).click();
    await expect(page.getByText("2 cards due, including 1 new")).toBeVisible();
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
    await expect(header.getByText(`${beforeReview + 12} XP`, { exact: true })).toBeVisible();

    // Reset and practise: no XP the second time.
    await page.goto(url);
    await page.getByRole("link", { name: rigTitle }).click();
    await map.locator('[data-id="vpc-basics"]').getByRole("button").click();
    while (!(await finish.isVisible())) await page.getByRole("button", { name: "Next" }).click();
    await finish.click();
    await questions.getByRole("button", { name: "Reset questions" }).click();
    await expect(cards).toHaveCount(1);
    await cards
      .first()
      .getByRole("radio", { name: new RegExp(right[rightPrompt] ?? "") })
      .click();
    await cards.first().getByRole("button", { name: "Check answer" }).click();
    await expect(cards.first().getByText("Practice: no XP")).toBeVisible();
    await expect(header.getByText(`${beforeReview + 12} XP`, { exact: true })).toBeVisible();

    // Profile, then calm mode.
    await header.getByRole("link", { name: "Profile" }).click();
    await expect(page.getByText("Level 1", { exact: true })).toBeVisible();
    await expect(page.getByText("1-day streak").first()).toBeVisible();
    await header.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("switch", { name: "Calm mode" }).click();
    await expect(header.getByText(`${beforeReview + 12} XP`, { exact: true })).toBeHidden();
    await expect(header.getByText("1-day streak")).toBeHidden();
    expect(errors).toEqual([]);
  });
});
