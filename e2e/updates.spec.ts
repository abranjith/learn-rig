import { existsSync } from "node:fs";
import { appendFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { execa } from "execa";
import { audit } from "./audit.js";
import { COURSE_AGENT, cli, PAGES_PRELOAD, smokeEnv, startServer } from "./serve-setup.js";

/**
 * Changing a course after its plan was approved, with the built app and command, a fake agent and
 * fake web pages (FEAT-030). Each test has a copy of a paper course and a server of its own.
 */
type Course = "spanish-mini" | "aws-mini";
const partWait = { timeout: 45_000 };
const spanish = "Spanish for English speakers";
const aws = "AWS architecture";
const lesson = 'Two verbs for "to be"';
const added = "Saying that something is there";
const dropped = "Set phrases to learn by heart";
const askedSite = "one.example.org";

const root = () => {
  const value = process.env.LEARN_RIG_E2E_ROOT;
  if (!value) throw new Error("The course server is unavailable");
  return value;
};
const control = (file: string) => join(root(), "control", file);
const git = async (course: Course, ...args: string[]) =>
  (await execa("git", args, { cwd: join(root(), course), env: smokeEnv(root()) })).stdout;
const subjects = async (course: Course) => (await git(course, "log", "--format=%s")).split("\n");
const read = (path: string) => readFile(join(root(), "spanish-mini", path), "utf8");

let stop: Awaited<ReturnType<typeof startServer>> | undefined;
async function serve(course: Course, change?: (folder: string) => Promise<void>) {
  stop = await startServer(
    async (folder, env) => {
      await mkdir(join(folder, "control"));
      const target = join(folder, course);
      await cp(new URL(`../fixtures/rigs/${course}/`, import.meta.url), target, {
        recursive: true,
      });
      await change?.(target);
      if (course === "aws-mini") {
        const echo = fileURLToPath(
          new URL("../packages/runner/test/fixtures/mcp-echo.mjs", import.meta.url),
        );
        const args = ["sources", "add", "aws-docs", "--mcp-command", process.execPath];
        await execa(process.execPath, [cli, ...args, "--arg", echo], { env });
      }
      await execa(process.execPath, [cli, "add", target], { env });
      for (const command of [
        ["init", "-b", "main"],
        ["add", "--", "."],
        ["commit", "-m", "Add a course"],
      ])
        await execa("git", command, { cwd: target, env });
    },
    (folder) => ({ control: join(folder, "control"), searches: join(folder, "searches.jsonl") }),
    { program: COURSE_AGENT, preload: PAGES_PRELOAD },
  );
}

const main = (page: Page) => page.getByRole("main");
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, ...(typeof name === "string" ? { exact: true } : {}) });
const changes = (page: Page) => page.getByRole("region", { name: "Changes to your course" });

async function openCourse(page: Page, title: string) {
  const url = process.env.LEARN_RIG_E2E_URL;
  if (!url) throw new Error("The course server is unavailable");
  await page.goto(url);
  await main(page).getByRole("link", { name: title }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}
async function openPlan(page: Page, title: string) {
  await openCourse(page, title);
  await page.getByRole("link", { name: "View plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Plan for ${title}` })).toBeVisible();
}
async function openLesson(page: Page, topic: string) {
  await page.getByRole("radio", { name: "List", exact: true }).click();
  await main(page)
    .getByRole("link", { name: new RegExp(`^${topic}`) })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: topic })).toBeVisible();
}

/** Accessibility and plain words in both themes, and no sideways scroll on a phone. */
async function check(page: Page, state: string, selector = "main") {
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await audit(page, selector);
    await page.screenshot({
      path: test.info().outputPath(`${state}-${theme}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.screenshot({ path: test.info().outputPath(`${state}-phone.png`), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
}

test.describe("changing an approved course", () => {
  // One at a time: each runs a server and a build, which would slow down the other specs.
  test.describe.configure({ mode: "default", timeout: 180_000 });
  test.use({ actionTimeout: 15_000 });
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });
  test.afterEach(async () => {
    await stop?.();
    stop = undefined;
  });

  test("reviews changes, builds them, reads the new lesson and undoes them", async ({ page }) => {
    await serve("spanish-mini");
    const hold = join(root(), "control", "changes.hold");
    await writeFile(hold, "");
    await openPlan(page, spanish);
    await button(page, "Ask for changes").click();
    const dialog = page.getByRole("dialog", { name: "Ask for changes" });
    await dialog.getByLabel("What should change?").fill("Add how to say that something is there.");
    await expect(dialog.getByText("Names to share for this search")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Plan these changes" }).click();

    // The course stays as it is while the agent works.
    await expect(main(page).getByText(/You can keep learning meanwhile/)).toBeVisible();
    await expect.poll(() => existsSync(control("changes.reached")), partWait).toBe(true);
    await expect(changes(page)).toHaveCount(0);
    const before = await read("curriculum.yaml");
    await rm(hold);

    await expect(changes(page)).toBeVisible(partWait);
    await expect(page.getByText("Your changes are ready to review.").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Changes to your course" })).toBeFocused();
    expect((await read("curriculum.yaml")).split("pendingChangeSet:")[0]?.trim()).toBe(
      before.trim(),
    );
    await changes(page).locator("summary").first().click();
    await expect(changes(page).getByText(added, { exact: true })).toBeVisible();
    await expect(changes(page).getByText("The past tense")).toHaveCount(1);
    await check(page, "changes");

    // Leave out one of the two new topics.
    await button(page, `Remove ${dropped} from these changes`).click();
    await expect(changes(page).getByText(dropped, { exact: true })).toHaveCount(0, partWait);
    await expect(button(page, "Approve and build")).toBeEnabled(partWait);
    await button(page, "Approve and build").click();
    await expect(page.getByText("Your course is ready.", { exact: true })).toBeVisible(partWait);

    // The map still hides this topic's name, but its address opens it.
    await openCourse(page, spanish);
    await page.goto(`${page.url().split("?")[0]}/topics/there-is/0`);
    await expect(page.getByRole("heading", { level: 1, name: added })).toBeVisible();
    await expect(
      main(page)
        .getByText(/shows one thing you can see/)
        .first(),
    ).toBeVisible();
    expect(await read("curriculum.yaml")).toContain("id: there-is");

    // Undoing the build takes back the lesson. The approved plan stays, as after every build.
    await page.goto(`${process.env.LEARN_RIG_E2E_URL?.split("#")[0]}activity`);
    await main(page).getByRole("link", { name: "Build the course" }).first().click();
    await button(page, "Undo this build").click();
    await page
      .getByRole("dialog", { name: "Undo this build?" })
      .getByRole("button", { name: "Undo this build" })
      .click();
    const written = join(root(), "spanish-mini", "nodes", "there-is", "L0.md");
    await expect.poll(() => existsSync(written), partWait).toBe(false);
    expect(await read("curriculum.yaml")).toContain("id: there-is");
  });

  test("plans a deeper depth from a lesson, with the names to share", async ({ page }) => {
    await serve("aws-mini");
    await openCourse(page, aws);
    // The map still hides this topic's name, but its address opens it.
    await page.goto(`${page.url().split("?")[0]}/topics/instance-basics/0`);
    await expect(page.getByRole("heading", { level: 1, name: "EC2 instances" })).toBeVisible();
    await button(page, "Plan Working knowledge").click();
    const dialog = page.getByRole("dialog", { name: "Go deeper" });
    await expect(dialog.getByRole("checkbox", { name: "Compute", exact: true })).toBeChecked();
    const names = dialog.getByRole("group", { name: "Names to share for this search" });
    await expect(names.getByRole("checkbox").first()).toBeChecked();
    await names.getByRole("checkbox", { name: /^EC2 instances/ }).click();
    await check(page, "names", "[data-slot=dialog-content]");
    await dialog.getByRole("button", { name: "Plan these changes" }).click();

    await expect(page.getByRole("heading", { level: 1, name: `Plan for ${aws}` })).toBeVisible();
    await expect(changes(page)).toBeVisible(partWait);
    await expect(changes(page)).toContainText("Deeper");
    // The topic to find sources for stays private, so only an agent without the web looked for them.
    const lines = (await readFile(join(root(), "searches.jsonl"), "utf8")).trim().split("\n");
    const searches = lines.map((line) => JSON.parse(line));
    expect(searches.map(({ web }) => web)).toEqual([false]);
    expect(searches[0]?.given).toContain("EC2 instances");
    await check(page, "deeper");

    await button(page, "Discard changes").click();
    await page
      .getByRole("dialog", { name: "Discard these changes?" })
      .getByRole("button", { name: "Discard changes" })
      .click();
    await expect(page.getByText("Changes discarded.").first()).toBeVisible(partWait);
    await expect(changes(page)).toHaveCount(0);
    expect(await git("aws-mini", "grep", "-c", "pendingChangeSet", "--", ".").catch(() => "")).toBe(
      "",
    );
  });

  test("checks sources, shows what changed and rewrites only that", async ({ page }) => {
    await serve("spanish-mini");
    await openCourse(page, spanish);
    await page.goto(`${page.url().split("?")[0]}/tools`);
    await button(page, "Check sources again").click();
    const dialog = page.getByRole("dialog", { name: "Check sources again" });
    await dialog.getByRole("radio", { name: "One topic" }).click();
    await dialog.getByRole("combobox", { name: "Topic" }).click();
    await page.getByRole("option", { name: lesson }).click();
    await dialog.getByRole("button", { name: "Check sources again" }).click();

    const found = page.getByRole("region", { name: "Sources checked" });
    await expect(found).toBeVisible(partWait);
    await expect(found.getByText("Nothing has been rewritten yet.")).toBeVisible();
    await expect(found.getByText(lesson)).toBeVisible();
    await check(page, "sources", "[aria-labelledby]:has(> h2)");
    expect(await subjects("spanish-mini")).toHaveLength(1);

    // The result survives a reload.
    await page.reload();
    await button(page, "Rewrite 1 lesson").click();
    await expect(button(page, "Rewrite 1 lesson")).toHaveCount(0);
    await expect.poll(async () => (await subjects("spanish-mini")).length, partWait).toBe(2);
    expect(await git("spanish-mini", "show", "--name-only", "--format=")).toContain(
      "nodes/ser-estar-overview/L0.md",
    );
  });

  test("allows a site that a lesson asked for, then rewrites the lesson", async ({ page }) => {
    await serve("spanish-mini", async (folder) => {
      const manifest = join(folder, "rig.yaml");
      const text = await readFile(manifest, "utf8");
      await writeFile(manifest, text.replace("contract: ^1.0.0", "contract: ^1.3.0"));
      await appendFile(
        join(folder, "nodes", "ser-estar-overview", "sources.yaml"),
        `requests:\n  - site: ${askedSite}\n    depth: L0\n    reason: It compares both verbs.\n`,
      );
    });
    await openCourse(page, spanish);
    await page.getByRole("link", { name: "1 site request to answer" }).click();
    const requests = page.getByRole("region", { name: "Site requests" });
    await expect(requests.getByText(`1 lesson asked for ${askedSite}`)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Site requests" })).toBeFocused();
    await check(page, "requests");
    await button(page, `Allow this site: ${askedSite}`).click();
    await expect(requests.getByText(`${askedSite} is allowed now.`, { exact: false })).toBeVisible(
      partWait,
    );
    // Allowing alone writes no lesson.
    expect(await git("spanish-mini", "show", "--name-only", "--format=")).not.toContain("L0.md");
    await button(page, `Rewrite 1 lesson at Overview: ${askedSite}`).click();
    await expect(page).toHaveURL(/\/activity\//);
    await expect
      .poll(async () => git("spanish-mini", "show", "--name-only", "--format="), partWait)
      .toContain("nodes/ser-estar-overview/L0.md");
    await expect(main(page).getByText(/^Took /)).toBeVisible(partWait);
    await openPlan(page, spanish);
    await expect(page.getByText("Site requests")).toHaveCount(0);
  });
});
