import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { execa } from "execa";
import startSmokeServer, { cli, smokeEnv } from "./serve-setup.js";

const awsTitle = "AWS architecture (paper rig)";
const swimTitle = "Freestyle swimming (paper rig)";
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
  return new URL(page.url()).pathname;
}

async function startReview(page: Page, node: string) {
  // TASK-007: The rig form starts the selected scope through the existing job route.
  await page
    .getByRole("region", { name: "Operations" })
    .getByRole("button", { name: "Mark reviewed" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Mark reviewed" });
  await dialog.getByRole("radio", { name: "One node" }).click();
  await dialog.getByRole("combobox", { name: "Node" }).click();
  await page.getByRole("option", { name: node, exact: true }).click();
  await dialog.getByRole("button", { name: "Start job" }).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9A-Z]{26}$/);
  // TASK-004/005: The real terminal mounts and can switch to accessible text.
  await expect(page.getByRole("region", { name: "Job output" }).locator(".xterm")).toBeVisible();
  await page.getByRole("switch", { name: "Show as text" }).click();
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
    await expect(page.locator('[data-pattern="job-status"]').getByText("Succeeded")).toBeVisible(
      jobWait,
    );
    const progress = page.getByRole("region", { name: "Progress" });
    await expect(
      progress.getByRole("listitem").filter({ hasText: /Commit [0-9a-f]{7}/ }),
    ).toHaveCount(1);
    // TASK-001/002/006: The Git diff is scoped to the rig and presents both changed lines.
    const changes = page.getByRole("region", { name: "Changes" });
    const lesson = changes.getByRole("table", { name: "Changes to nodes/vpc-basics/L0.md" });
    await expect(lesson.getByText("− status: draft", { exact: true })).toBeVisible();
    await expect(lesson.getByText("+ status: reviewed", { exact: true })).toBeVisible();
    await changes.getByRole("button", { name: "Revert", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Revert this job?" })
      .getByRole("button", { name: "Confirm revert" })
      .click();
    await expect(changes.getByText("Changes reverted by job", { exact: false })).toBeVisible(
      jobWait,
    );
    const { repo, env } = setup();
    const log = await execa("git", ["log", "-1", "--format=%B"], { cwd: repo, env });
    expect(log.stdout).toContain("Rig-Op: revert");
    // TASK-008: The global history and the rig home both link to the two jobs.
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Jobs" })
      .click();
    const history = page.getByRole("table", { name: "Job history" });
    await expect(history.getByRole("link", { name: "Mark reviewed" })).toBeVisible();
    await expect(history.getByRole("link", { name: "Revert", exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Rig", exact: true }).click();
    await page.getByRole("option", { name: awsTitle }).click();
    await expect(page).toHaveURL(new RegExp(`/jobs\\?rig=${rig.split("/").at(-1)}$`));
    await page.goto(new URL(rig, page.url()).href);
    const recent = page.getByRole("region", { name: "Recent jobs" });
    await expect(recent.getByRole("link", { name: "Mark reviewed" })).toBeVisible();
    await expect(recent.getByRole("link", { name: "Revert", exact: true })).toBeVisible();
  });

  test("keeps the changes from another review", async ({ page }) => {
    await openRig(page, awsTitle);
    await startReview(page, "EC2 instances");
    // TASK-006: Keep records the decision and removes the available actions.
    const changes = page.getByRole("region", { name: "Changes" });
    await expect(changes.getByRole("button", { name: "Keep", exact: true })).toBeEnabled(jobWait);
    await changes.getByRole("button", { name: "Keep", exact: true }).click();
    await expect(changes.getByText("Changes kept", { exact: true })).toBeVisible();
    await expect(changes.getByRole("button", { name: "Revert", exact: true })).toHaveCount(0);
  });

  test("answers Git consent in the PTY and shows the resulting review commit", async ({ page }) => {
    await openRig(page, swimTitle);
    await startReview(page, "Breathe out under water");
    const output = page.getByRole("region", { name: "Job output" });
    // TASK-003/004: The text view receives the PTY prompt and xterm sends the reply.
    await expect(output).toContainText("Make the rig its own repository?", jobWait);
    await page.getByRole("switch", { name: "Show as text" }).click();
    await output.locator(".xterm").click();
    await page.keyboard.type("y");
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-pattern="job-status"]').getByText("Succeeded")).toBeVisible(
      jobWait,
    );
    // TASK-001/006: A job's diff excludes the git-init commit which preceded it.
    const changes = page.getByRole("region", { name: "Changes" });
    await expect(changes.getByText(/^1 commit ·/)).toBeVisible();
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
    await dialog.getByRole("combobox", { name: "Node" }).click();
    await page.getByRole("option", { name: "Virtual private clouds", exact: true }).click();
    await expect(dialog.getByText("give --track or --node, not both")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Start job" })).toBeDisabled();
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
      .getByRole("region", { name: "Recent jobs" })
      .getByRole("link", { name: "All jobs for this rig" })
      .click();
    const cliRow = page
      .getByRole("table", { name: "Job history" })
      .getByRole("row")
      .filter({ hasText: "CLI" });
    await cliRow.getByRole("link", { name: "Mark reviewed" }).click();
    await expect(page.getByText(/its output was not recorded/)).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Progress" }).getByText(/Commit [0-9a-f]{7}/),
    ).toBeVisible();
  });
});
