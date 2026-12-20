import { expect, type Page, test } from "@playwright/test";
import startSmokeServer from "./serve-setup.js";

// The Arena end to end (FEAT-012 TASK-012): a real `rig serve` and `rig grade`, with a fake
// `claude` that answers round 1, then round 2, from `e2e/fixtures/grade-round-*.jsonl`. The
// quotes in those fixtures are copied from the answers typed below.

const rigTitle = "AWS architecture";
const scenarioTitle = "A three-tier network for a payments API";
const ANSWER = {
  "Network layout":
    "Application servers and the database live in private subnets. Only the load balancer sits in public subnets.",
  Routing: "Each private subnet routes only to the load balancer.",
  "Failure modes": "If something fails we restore from backups.",
};
const FOLLOW_UP =
  "Every tier runs in two zones, so losing one zone leaves the other one serving traffic.";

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
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** The XP total, shown on Review since the header became search-first (FEAT-017). */
async function xp(page: Page, url: string) {
  await page.goto(new URL("/review", url).href);
  const counter = page.getByRole("main").locator('[data-pattern="xp-counter"]');
  await expect(counter).toHaveText(/^\d+ XP$/);
  const value = Number.parseInt((await counter.textContent()) ?? "", 10);
  await page.goBack();
  return value;
}

/** Settings and Activity live in the header's "Settings and more" menu. */
async function openMenuItem(page: Page, name: string) {
  await page.getByRole("banner").getByRole("button", { name: "Settings and more" }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

test("answers a boss scenario, takes the follow-up round, and passes", async ({ page }) => {
  test.setTimeout(120_000);
  await withServer(async (url) => {
    const errors = browserErrors(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(url);
    await expect(page.getByTestId("rig-card").first()).toBeVisible();
    const before = await xp(page, url);
    await page.getByTestId("rig-card").getByRole("link", { name: rigTitle }).click();

    // 1. Course → Arena → the networking boss.
    await page.getByTestId("arena-card").getByRole("link", { name: "Challenges" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Challenges" })).toBeVisible();
    const boss = page.getByRole("region", { name: "Networking review" });
    await expect(boss.locator("[data-status=new]")).toBeVisible();
    await boss.getByRole("link", { name: scenarioTitle }).click();

    // 2. Answer → grading → round 1 (not passed, one text hidden, no reference).
    await expect(page.getByRole("heading", { level: 1, name: scenarioTitle })).toBeVisible();
    for (const [label, text] of Object.entries(ANSWER)) {
      await page.getByLabel(label, { exact: true }).fill(text);
    }
    await page.getByRole("button", { name: "Submit answer" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByText(/Checking your answer|Round 1 feedback/).first()).toBeVisible();
    const round1 = page.getByRole("group", { name: "Message from Ada" }).first();
    await expect(round1).toContainText("A clean separation", { timeout: 60_000 });
    await expect(page.getByText("3 / 6 points · pass mark 4")).toBeVisible();
    await expect(page.getByText("Not passed yet").first()).toBeVisible();
    await expect(
      page.getByText("A property you missed (shown when the attempt is complete)").first(),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "One valid review" })).toHaveCount(0);

    // 3. One follow-up answer → round 2 → passed, +50 XP, the reference and the checklist.
    await page
      .getByLabel("1. What happens to each tier when one Availability Zone goes down?")
      .fill(FOLLOW_UP);
    await page.getByRole("button", { name: "Answer follow-ups" }).click();
    await expect(page.getByText(/closes the resilience gap/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("5 / 6 points · Passed")).toBeVisible();
    const attempt = page.getByRole("region", { name: "Attempt" });
    await expect(attempt.getByText("+50 XP")).toBeVisible();
    await expect(page.getByRole("heading", { name: "One valid review" })).toBeVisible();
    await expect(page.getByText(/a NAT gateway per zone for outbound updates/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "The full checklist" })).toBeVisible();
    await expect(
      page.getByText("Private tiers have a deliberate path for outbound updates.").first(),
    ).toBeVisible();

    // 4. XP rose by 50; the map's boss node is applied.
    expect(await xp(page, url)).toBe(before + 50);
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: rigTitle })
      .click();
    const map = page.getByRole("region", { name: "Concept map" });
    await expect(map.getByRole("button", { name: /Challenge: Networking review/ })).toContainText(
      "Mastered",
    );

    // 5. The grade job's page: "Check answer", nothing to keep or revert.
    await openMenuItem(page, "Activity");
    await page.getByRole("link", { name: "Check answer" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Task: Check answer" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Keep|Revert/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open attempt" })).toBeVisible();

    // 6. Game elements hides the XP award.
    await openMenuItem(page, "Settings");
    await page.getByRole("switch", { name: "Game elements" }).click();
    await page.goBack();
    await page.getByRole("link", { name: "Open attempt" }).click();
    await expect(page.getByText(/closes the resilience gap/)).toBeVisible();
    await expect(page.getByRole("region", { name: "Attempt" }).getByText("+50 XP")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
