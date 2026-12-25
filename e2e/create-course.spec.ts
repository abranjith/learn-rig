import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { audit } from "./audit.js";
import { COURSE_AGENT, PAGES_PRELOAD, type ServerOptions, startServer } from "./serve-setup.js";

/**
 * A course from the first question to its last lesson, with the built app and command, a fake
 * agent and fake web pages. No test here reaches the internet.
 */
const name = "green-tea";
const title = "Brewing green tea";
const marker = "zebramarker";
const partWait = { timeout: 30_000 };
const removed = "Where to keep the leaves";
const written = "Water at a glance";
const pauseLabel = "Pause after each stage so I can review it";
const lessons = ["water-overview", "water-heat", "water-taste", "leaves-overview", "leaf-amount"];

const root = () => {
  const value = process.env.LEARN_RIG_E2E_ROOT;
  if (!value) throw new Error("The course server is unavailable");
  return value;
};
const control = (file: string) => join(root(), "control", file);
/** The agent waits at the point of this name until it is released. */
const hold = (point: string) => writeFile(control(`${point}.hold`), "");
const release = (point: string) => rm(control(`${point}.hold`));
const reached = (point: string) =>
  expect.poll(() => existsSync(control(`${point}.reached`)), partWait).toBe(true);

let stop: Awaited<ReturnType<typeof startServer>> | undefined;
const serve = async (options: ServerOptions = {}) => {
  stop = await startServer(
    async (folder) => {
      await mkdir(join(folder, "control"));
    },
    (folder) => ({ control: join(folder, "control"), report: join(folder, "agent.jsonl") }),
    { program: COURSE_AGENT, preload: PAGES_PRELOAD, ...options },
  );
};

const main = (page: Page) => page.getByRole("main");
const gitBox = (page: Page) =>
  page.getByRole("checkbox", { name: "Keep this course's history with Git" });
const start = (page: Page) => page.getByRole("button", { name: "Start research" });
const topic = (page: Page) => page.getByRole("textbox", { name: "What do you want to learn?" });

async function openForm(page: Page) {
  const url = process.env.LEARN_RIG_E2E_URL;
  if (!url) throw new Error("The course server is unavailable");
  await page.goto(url);
  // Without courses, How it works has the only one.
  await page.getByRole("link", { name: "Add a course" }).click();
  await page
    .getByRole("dialog", { name: "Add a course" })
    .getByRole("button", { name: "Create a new course" })
    .or(page.getByRole("dialog").getByRole("link", { name: "Create a new course" }))
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Create a new course" })).toBeVisible();
}
async function fillForm(page: Page) {
  await topic(page).fill(title);
  await page
    .getByRole("textbox", { name: "What do you want to be able to do?" })
    .fill(`Brew a good cup ${marker}`);
  await page
    .getByRole("textbox", { name: "What do you already know about it?" })
    .fill(`I drink it daily ${marker}`);
  await page.getByRole("textbox", { name: "Short name" }).fill(name);
}

/** Accessibility and plain words in both themes, and no sideways scroll on a small phone. */
async function check(page: Page, state: string) {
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
  await page.setViewportSize({ width: 1280, height: 720 });
}
const stage = (page: Page, text: string): Locator =>
  main(page).getByRole("listitem").filter({ hasText: text });

test.describe("creating a course", () => {
  test.describe.configure({ mode: "parallel", timeout: 180_000 });
  test.use({ actionTimeout: 15_000 });
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });
  test.afterEach(async () => {
    await stop?.();
    stop = undefined;
  });

  test("goes from the form to a plan, a build and a finished course", async ({ page }) => {
    await serve();
    for (const point of ["outline", "chapter-leaves", "lesson-water-taste", "lesson-leaf-amount"])
      await hold(point);

    // Without the Git box nothing starts, and the box says why.
    await openForm(page);
    await fillForm(page);
    await check(page, "form");
    await start(page).click();
    await expect(
      page.getByText("Tick this box to create the course.", { exact: false }),
    ).toBeVisible();
    await expect(gitBox(page)).toBeFocused();
    await gitBox(page).click();
    await start(page).click();

    await expect(page.getByRole("heading", { level: 1, name: `Creating ${name}` })).toBeVisible();
    const address = page.url();
    await reached("outline");
    await check(page, "running");
    await release("outline");

    // The topics are there, and one of two chapters waits for its sources.
    await reached("chapter-leaves");
    await expect(stage(page, "Find sources for each topic")).toContainText("1 of 2 chapters", {
      timeout: 30_000,
    });
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Home" })
      .click();
    await expect(main(page).getByText(`Creating ${name}`)).toBeVisible();
    await page.getByRole("link", { name: "Open task" }).click();
    await expect(page).toHaveURL(address);
    await expect(page.getByRole("button", { name: "Stop research" })).toBeEnabled();
    await release("chapter-leaves");

    // The plan opens by itself.
    await expect(page.getByRole("heading", { level: 1, name: `Plan for ${title}` })).toBeVisible(
      partWait,
    );
    await expect(page.getByText("Your plan is ready.", { exact: true }).first()).toBeVisible();
    await main(page).getByText("Leaves", { exact: true }).click();
    const menu = page.getByRole("button", { name: `Edit ${removed}`, exact: true });
    await menu.click();
    await page.getByRole("menuitem", { name: "Remove topic" }).click();
    await expect(page.getByText("Plan updated.", { exact: true })).toBeVisible(partWait);
    await expect(menu).toHaveCount(0);

    // The first part is held at its last lesson, so the build runs while a lesson is read.
    await page.getByRole("button", { name: "Approve and build" }).click();
    await reached("lesson-water-taste");
    const chip = page.getByRole("banner").locator('[data-pattern="build-indicator"]');
    await expect(chip).toHaveAccessibleName(`Building ${title}: 2 of 5 lessons`, partWait);
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: title })
      .click();
    await page.getByRole("radio", { name: "List", exact: true }).click();
    await page.getByRole("link", { name: new RegExp(`^${written}`) }).click();
    await expect(page.getByRole("heading", { level: 1, name: written })).toBeVisible();
    await expect(chip).toHaveAccessibleName(`Building ${title}: 2 of 5 lessons`);
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: title })
      .click();

    const panel = page.locator('[data-pattern="build-status"]');
    const pause = panel.getByRole("switch", { name: pauseLabel });
    await pause.click();
    await expect(pause).toBeChecked();
    await expect(pause).toBeEnabled();
    await release("lesson-water-taste");
    await expect(panel.getByText("This stage is ready to read.", { exact: false })).toBeVisible(
      partWait,
    );
    // The paused task may need a moment to end; until then a new build is refused (see TODO.md).
    await expect(async () => {
      await panel.getByRole("button", { name: "Continue" }).click({ timeout: 2000 });
      await expect(panel.getByText("Writing your course")).toBeVisible({ timeout: 3000 });
    }).toPass(partWait);
    await release("lesson-leaf-amount");
    await expect(page.getByText(`${title} is ready to study.`, { exact: true })).toBeVisible(
      partWait,
    );
    await page.getByRole("radio", { name: "List", exact: true }).click();
    // Topics keep their titles hidden until the chapter is explored, so their addresses are read.
    const links = main(page).locator('a[href*="/topics/"]');
    await expect(links).toHaveCount(lessons.length);
    const addresses = await links.evaluateAll((all) =>
      all.map((link) => link.getAttribute("href")),
    );
    expect(addresses.map((href) => href?.split("/").at(-2))).toEqual(lessons);

    // The answers went to the agent in a file: in no argument, no start event, no file left over.
    const home = join(root(), "home");
    const report = await readFile(join(root(), "agent.jsonl"), "utf8");
    expect(report.split("\n").filter(Boolean).length).toBeGreaterThanOrEqual(8);
    expect(report).not.toContain(marker);
    const logs = (await readdir(join(home, "jobs"))).filter((file) => file.endsWith(".jsonl"));
    expect(logs.length).toBeGreaterThanOrEqual(3);
    for (const file of logs)
      expect(await readFile(join(home, "jobs", file), "utf8"), file).not.toContain(marker);
    expect(await readdir(join(home, "creating"))).toEqual([]);
    // The course itself keeps them, as the form says it needs to.
    expect(await readFile(join(home, "rigs", name, "rig.yaml"), "utf8")).toContain(marker);
  });

  test("adds a folder of the learner's own from the form", async ({ page }) => {
    await serve();
    const notes = join(root(), "Tea Notes");
    await mkdir(notes);
    await openForm(page);
    await fillForm(page);
    await page.getByText("Choose sources (optional)").click();
    await page.getByRole("button", { name: "Add a folder of your own" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a folder of your own" });
    const choose = dialog.getByRole("button", { name: "Choose folder" });
    // A test can't use the system's folder window, so this gives its answer. The rest is real.
    let folder = root();
    await page.route("**/api/folder-picker", (route) =>
      route.fulfill({ json: { status: "picked", path: folder } }),
    );

    // The folder around it holds the app's own files.
    await choose.click();
    await expect(dialog.getByRole("alert")).toContainText("Choose a smaller folder");
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await audit(page, "[role=dialog]");
      await page.screenshot({ path: test.info().outputPath(`add-folder-${theme}.png`) });
    }
    folder = notes;
    await choose.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: "tea-notes Folder" })).toBeChecked();
    await expect(topic(page)).toHaveValue(title);
    await check(page, "sources");
    const config = JSON.parse(await readFile(join(root(), "home", "config.json"), "utf8"));
    expect(Object.keys(config.sources)).toEqual(["tea-notes"]);

    // The form offers it after a reload too.
    await page.reload();
    await page.getByText("Choose sources (optional)").click();
    await expect(page.getByRole("checkbox", { name: "tea-notes Folder" })).toBeChecked();
  });

  test("says that the agent is missing, and leaves no folder", async ({ page }) => {
    await serve({ installAgent: false });
    await openForm(page);
    await fillForm(page);
    await gitBox(page).click();
    await start(page).click();
    const heading = page.getByRole("heading", {
      level: 1,
      name: "The course couldn't be created",
    });
    await expect(heading).toBeVisible(partWait);
    await expect(page.getByText("Your coding agent wasn't found.", { exact: false })).toBeVisible();
    await check(page, "failed");
    expect(await readdir(join(root(), "home", "rigs"))).toEqual([]);
    expect(await readdir(join(root(), "home", "creating"))).toEqual([]);
  });

  test("goes back to a filled-in form after a stop", async ({ page }) => {
    await serve();
    await hold("outline");
    await openForm(page);
    await fillForm(page);
    await gitBox(page).click();
    await start(page).click();
    await reached("outline");
    await page.getByRole("button", { name: "Stop research" }).click();
    const heading = page.getByRole("heading", { level: 1, name: "Research stopped" });
    await expect(heading).toBeVisible(partWait);
    await expect(heading).toBeFocused();
    await expect(page.getByText("No course was created.", { exact: false })).toBeVisible();
    await page.getByRole("link", { name: "Back to the form" }).click();
    await expect(topic(page)).toHaveValue(title);
    await expect(page.getByRole("textbox", { name: "Short name" })).toHaveValue(name);
    await expect(gitBox(page)).not.toBeChecked();
    expect(await readdir(join(root(), "home", "rigs"))).toEqual([]);
  });
});
