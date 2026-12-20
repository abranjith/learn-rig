import { expect, type Locator, test } from "@playwright/test";
import startSmokeServer from "./serve-setup.js";

const right =
  /Exactly one|A route to an internet gateway in its route table|It spans every Availability Zone in its region|Its IPv4 range in CIDR notation/;
async function check(card: Locator, miss = false) {
  await card
    .getByRole("radio", {
      name: miss ? /It spans every region in the account|Its Availability Zone/ : right,
    })
    .click();
  await card.getByRole("button", { name: "Check answer" }).click();
  await expect(card).toHaveAttribute("data-status", miss ? "incorrect" : "correct");
}

test("reveals a region, builds a combo, collects cards and beats a previous score", async ({
  page,
}) => {
  test.setTimeout(120000);
  const stop = await startSmokeServer();
  try {
    const url = process.env.LEARN_RIG_E2E_URL;
    if (!url) throw new Error("Missing serve URL");
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    const header = page.getByRole("navigation", { name: "Main navigation" });
    const banner = page.getByRole("banner");
    const goals = page.getByTestId("goals-card").locator("[data-quest]");
    const map = page.getByRole("region", { name: "Course map" });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const cards = page.locator('[data-pattern="follow-up-question"]');
    const overview = map.getByRole("button", { name: /Networking at a glance,/ });
    const concept = map.getByRole("button", { name: /Virtual private clouds,/ });
    // Lessons show every step at once: scrolling past the last step records the read.
    async function handoff() {
      const recorded = page.waitForResponse(
        (response) => response.url().endsWith("/read") && response.request().method() === "POST",
      );
      await page.locator("[data-beat]").last().scrollIntoViewIfNeeded();
      await recorded;
      await expect(cards).toHaveCount(2);
    }
    async function read() {
      await handoff();
      await check(cards.first());
      await check(cards.last());
    }
    await page.goto(url);
    await page.getByTestId("rig-card").getByRole("link", { name: "AWS architecture" }).click();
    await expect(overview).toBeVisible();
    const home = page.url();
    await expect(map.getByText("Hidden topic")).toHaveCount(3);
    await expect(concept).toHaveCount(0);
    await overview.click();
    await page.locator("#peek-action").click();
    await read();
    // Today's goals moved from Review to Home; the streak lives in the header's journey chip.
    await header.getByRole("link", { name: "Home", exact: true }).click();
    await expect(goals).toHaveCount(3);
    await expect(goals.first()).toContainText(/Done|1\/2/);
    await expect(banner.getByTestId("journey-streak")).toHaveText("1");
    await expect(
      banner.getByRole("link", { name: /^Your journey: Seed, 1-day streak/ }),
    ).toBeVisible();
    await page.goto(home);
    await expect(map.getByText("Hidden topic")).toHaveCount(1);
    await concept.click();
    await page.locator("#peek-action").click();
    await read();
    await header.getByRole("link", { name: /Review/ }).click();
    await expect(page.getByText(/About .* min · 5 cards/)).toBeVisible();
    await button("Start review").click();
    for (let n = 1; n <= 4; n++) {
      await check(cards);
      if (n === 4)
        await expect(page.locator('[data-pattern="combo-meter"]')).toHaveAttribute(
          "data-multiplier",
          "2",
        );
      await button("Next").click();
    }
    await button("Show answer").click();
    await page.keyboard.press("3");
    await button("Finish").click();
    // The final review reward crosses 100 XP. The hold releases on the summary.
    const growth = page.getByRole("dialog", { name: "Your Seed became a Sprout" });
    await expect(growth).toBeVisible();
    await growth.getByRole("button", { name: "Keep going" }).click();
    await expect(page.getByText(/Best combo ×2/)).toBeVisible();
    await expect(page.getByText("Time taken")).toBeVisible();
    await expect(page.getByText(/5 rated · 5 recalled/)).toBeVisible();
    await page.goto(home);
    await page.getByRole("link", { name: "Sticker book" }).click();
    await expect(page.getByRole("button", { name: /Networking at a glance/ })).toContainText(
      "Silver",
    );
    await expect(page.getByText("Hidden topic")).toHaveCount(2);
    const collection = page.url();
    await page.getByRole("button", { name: /Virtual private clouds/ }).click();
    await handoff();
    await page
      .getByRole("region", { name: "Check yourself" })
      .getByRole("link", { name: "Beat your best" })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: /^Beat your best · / })).toBeVisible();
    await button("Start").click();
    for (const first of [true, false]) {
      await check(cards, first);
      await button("Next").click();
      await check(cards);
      await button("Next").click();
      if (first) {
        await expect(page.getByRole("region", { name: "Scores" })).toBeVisible();
        await button("Beat your best").click();
      }
    }
    const round = page.getByRole("region", { name: "Scores" }).locator('[data-score="round"]');
    await expect(round).toHaveAttribute("data-emphasis", "new-best");
    await expect(page.getByText(/^New best: /)).toBeVisible();
    await banner.getByTestId("journey-chip").click();
    await page.getByRole("link", { name: /Virtual private clouds · Best: 2 of 2/ }).click();
    await expect(page).toHaveURL(/replay$/);

    await banner.getByRole("button", { name: "Settings and more" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await page.getByRole("switch", { name: "Game elements" }).click();
    await expect(banner.getByTestId("journey-streak")).toHaveCount(0);
    await expect(banner.getByRole("link", { name: "Your journey", exact: true })).toBeVisible();
    await page.goto(home);
    await expect(
      map.getByRole("button", {
        name: /, (new|read|answered|remembered|mastered|challenge|up next)/,
      }),
    ).toHaveCount(7);
    await header.getByRole("link", { name: /Review/ }).click();
    await expect(page.getByRole("heading", { name: "Review", exact: true })).toBeVisible();
    await header.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page.getByTestId("rig-card").first()).toBeVisible();
    await expect(page.locator("[data-quest]")).toHaveCount(0);
    await page.goto(collection);
    await expect(page.getByText("Streak savers")).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await stop();
  }
});
