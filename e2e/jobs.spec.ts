import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { execa } from "execa";
import { audit } from "./audit.js";
import startSmokeServer, { cli, smokeEnv } from "./serve-setup.js";

const awsTitle = "AWS architecture";
const swimTitle = "Freestyle swimming";
const jobWait = { timeout: 30_000 };

function setup() {
  const url = process.env.LEARN_RIG_E2E_URL;
  const root = process.env.LEARN_RIG_E2E_ROOT;
  if (!url || !root) throw new Error("The smoke server is unavailable");
  return { url, root, env: smokeEnv(root), repo: join(root, "paper-rigs") };
}

async function openRig(page: Page, title: string) {
  await page.goto(setup().url);
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const path = new URL(page.url()).pathname;
  await page.getByRole("link", { name: "Course tools", exact: true }).click();
  return path;
}

async function startReview(page: Page, node: string, asks = false) {
  // TASK-007: The rig form starts the selected scope through the existing job route.
  await page
    .getByRole("region", { name: "Write and improve" })
    .getByRole("button", { name: "Mark as checked" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Mark as checked" });
  await dialog.getByRole("radio", { name: "One topic" }).click();
  await dialog.getByRole("combobox", { name: "Topic" }).click();
  await page.getByRole("option", { name: node, exact: true }).click();
  await dialog.getByRole("button", { name: "Mark as checked" }).click();
  await expect(page).toHaveURL(/\/activity\/[0-9A-Z]{26}$/);
  // The terminal waits in a closed section, and opens by itself when the task asks something.
  if (asks) await expect(page.getByText(/is waiting for an answer/)).toBeVisible(jobWait);
  else await page.getByText("Technical details", { exact: true }).first().click();
  // TASK-004/005: The real terminal mounts and can switch to accessible text.
  await expect(
    page.getByRole("region", { name: "Output from the command line" }).locator(".xterm"),
  ).toBeVisible();
  await page.getByRole("switch", { name: "Show as text" }).click();
}

/** Accessibility in both themes, and no sideways scroll on a small phone. */
async function checkPage(page: Page, state: string) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await audit(page, "main");
    await page.screenshot({
      path: test.info().outputPath(`${state}-${theme}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 320, height: 740 });
  await page.screenshot({ path: test.info().outputPath(`${state}-phone.png`), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
}

test.describe("jobs from the shell", () => {
  // The smoke tests mutate the same paper rigs, so wait for one review/revert before starting another.
  test.describe.configure({ mode: "serial", timeout: 120_000 });
  let stop: Awaited<ReturnType<typeof startSmokeServer>> | undefined;
  test.beforeAll(async () => {
    stop = await startSmokeServer();
  });
  test.afterAll(async () => {
    await stop?.();
  });

  test("runs a review, verifies its diff, reverts it and shows both jobs in history", async ({
    page,
  }) => {
    const rig = await openRig(page, awsTitle);
    await startReview(page, "Virtual private clouds");
    // TASK-005: The real job ends and the job log supplies the task and commit.
    await expect(
      page.locator('[data-pattern="job-status"]').getByText("Done", { exact: true }),
    ).toBeVisible(jobWait);
    // The only step is open; its commit is one of its own technical details.
    const steps = page.getByRole("list", { name: "Steps" });
    await steps.getByText("Technical details").click();
    await expect(steps.getByText(/^Commit [0-9a-f]{7}$/)).toBeVisible();
    // TASK-001/002/006: The Git diff is scoped to the rig and presents both changed lines.
    const main = page.getByRole("main");
    await main.getByText("Files changed", { exact: true }).click();
    const lesson = main.getByRole("table", { name: "Changes to nodes/vpc-basics/L0.md" });
    await expect(lesson.getByText("− status: draft", { exact: true })).toBeVisible();
    await expect(lesson.getByText("+ status: reviewed", { exact: true })).toBeVisible();
    await main.getByRole("button", { name: "Undo", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Undo these changes?" })
      .getByRole("button", { name: "Confirm undo" })
      .click();
    await expect(main.getByText("Changes undone", { exact: false })).toBeVisible(jobWait);
    const { repo, env } = setup();
    const log = await execa("git", ["log", "-1", "--format=%B"], { cwd: repo, env });
    expect(log.stdout).toContain("Rig-Op: revert");
    // TASK-008: The global history and the rig home both link to the two jobs.
    await page.getByRole("banner").getByRole("button", { name: "Settings and more" }).click();
    await page.getByRole("menuitem", { name: "Activity", exact: true }).click();
    const history = page.getByRole("table", { name: "Task history" });
    await expect(history.getByRole("link", { name: "Mark as checked" })).toBeVisible();
    await expect(history.getByRole("link", { name: "Undo", exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Course", exact: true }).click();
    await page.getByRole("option", { name: awsTitle }).click();
    await expect(page).toHaveURL(new RegExp(`/activity\\?course=${rig.split("/").at(-1)}$`));
    await page.goto(new URL(`${rig}/tools`, page.url()).href);
    const recent = page.getByRole("region", { name: "Recent tasks" });
    await expect(recent.getByRole("link", { name: "Mark as checked" })).toBeVisible();
    await expect(recent.getByRole("link", { name: "Undo", exact: true })).toBeVisible();
  });

  test("keeps the changes from another review", async ({ page }) => {
    await openRig(page, awsTitle);
    await startReview(page, "EC2 instances");
    // TASK-006: Keep records the decision and removes the available actions.
    const changes = page.getByRole("main");
    await expect(changes.getByRole("button", { name: "Keep", exact: true })).toBeEnabled(jobWait);
    await changes.getByRole("button", { name: "Keep", exact: true }).click();
    await expect(changes.getByText("Changes kept", { exact: true })).toBeVisible();
    await expect(changes.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
  });

  test("answers Git consent in the PTY and shows the resulting review commit", async ({ page }) => {
    await openRig(page, swimTitle);
    await startReview(page, "Breathe out under water", true);
    const output = page.getByRole("region", { name: "Output from the command line" });
    // TASK-003/004: The text view receives the PTY prompt and xterm sends the reply.
    // The terminal breaks lines at its own width, so only the end of the question is sure.
    await expect(output).toContainText("(y/N)", jobWait);
    await page.getByRole("switch", { name: "Show as text" }).click();
    await output.locator(".xterm").click();
    await page.keyboard.type("y");
    await page.keyboard.press("Enter");
    await expect(
      page.locator('[data-pattern="job-status"]').getByText("Done", { exact: true }),
    ).toBeVisible(jobWait);
    // TASK-001/006: A job's diff excludes the git-init commit which preceded it.
    const changes = page.getByRole("main");
    await changes.getByText("Files changed", { exact: true }).click();
    await expect(changes.getByText(/^1 commit ·/).first()).toBeVisible();
    await expect(
      changes.getByRole("table", { name: "Changes to nodes/exhale-underwater/L0.md" }),
    ).toBeVisible();
  });

  test("rejects choosing a node and track together without starting an agent", async ({ page }) => {
    await openRig(page, awsTitle);
    let jobsStarted = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/api/jobs")
        jobsStarted++;
    });
    // TASK-007: The contract rejects the two scopes before POST.
    await page.getByRole("button", { name: "Add practice" }).click();
    const dialog = page.getByRole("dialog", { name: "Add practice" });
    await dialog.getByRole("checkbox", { name: "Networking", exact: true }).check();
    await dialog.getByRole("combobox", { name: "Topic" }).click();
    await page.getByRole("option", { name: "Virtual private clouds", exact: true }).click();
    await expect(dialog.getByText("Choose chapters or a single topic.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Add practice" })).toBeDisabled();
    expect(jobsStarted).toBe(0);
  });

  test("shows a review started from the CLI in job history with its logged progress", async ({
    page,
  }) => {
    const { repo, env } = setup();
    const result = await execa(
      process.execPath,
      [cli, "review", join(repo, "aws-mini"), "--node", "subnets-and-routing", "--json"],
      { env },
    );
    const job = JSON.parse(result.stdout);
    expect(job.status).toBe("succeeded");
    // TASK-005/008: Reconciliation imports terminal jobs and their progress into the shell.
    await openRig(page, awsTitle);
    await page
      .getByRole("region", { name: "Recent tasks" })
      .getByRole("link", { name: "See all activity" })
      .click();
    const cliRow = page
      .getByRole("table", { name: "Task history" })
      .getByRole("row")
      .filter({ hasText: "Command line" });
    await cliRow.getByRole("link", { name: "Mark as checked" }).click();
    const steps = page.getByRole("list", { name: "Steps" });
    await steps.getByText("Technical details").click();
    await expect(steps.getByText(/^Commit [0-9a-f]{7}$/)).toBeVisible();
    await page.getByText("Technical details", { exact: true }).last().click();
    await expect(page.getByText(/its output was not recorded/)).toBeVisible();
    // Closed again: the command has the words of the command line.
    await page.getByText("Technical details", { exact: true }).last().click();
    await checkPage(page, "task");
  });
});
