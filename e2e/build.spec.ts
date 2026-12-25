import { appendFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { execa } from "execa";
import { audit } from "./audit.js";
import { cli, type FakeAgent, smokeEnv, startServer, withPathFirst } from "./serve-setup.js";

const title = "Freestyle swimming";
const uuid = "961bdf88-39d4-47ad-939b-e842f6cd7125";
const partWait = { timeout: 45_000 };

// The first topic of each of two chapters has no lesson yet, and each chapter is a part of its
// own. So only one lesson is written at a time. The other two lessons are already there.
const first = "Why freestyle feels breathless";
const second = "Feel the water";
const PHASES = `phases:
  - id: breathing
    title: Breathing
    op: author
    args: { level: L0, tracks: [freestyle-breathing] }
  - id: water
    title: Water
    op: author
    args: { level: L0, tracks: [water-feel] }
`;
const SECOND_CHAPTER = `  - id: water-feel
    title: Water feel
    nodes:
      - id: feel-the-water
        title: ${second}
        role: overview
      - id: water-boss
        title: Plan a drill session
        role: boss
`;

const beat = (id: number) => `::::beat{#b${id}}
Practise step ${id} slowly before you add the stroke.
::::
`;
const LESSON = `::::hunch
What happens to the bubbles if you hum louder?

:::reveal
More bubbles, and your lungs empty faster.
:::
::::

::::beat{#b1}
Practise the first step slowly.

:::analogy{familiar="A steady rhythm" concept="Repeated steps"}
Keep the spacing even, so each step has time.
::breaks[Water slows you down in a way a drum never does.]
:::
::::

${[2, 3].map(beat).join("\n")}`;
const QUESTIONS = {
  items: [1, 2, 3, 4].map((n) => ({
    id: `q-step-${n}`,
    tests: "b1",
    payload: {
      prompt: `What helps with step ${n}?`,
      options: [
        { id: "a", text: "Practising slowly" },
        { id: "b", text: "Holding your breath" },
      ],
      answer: ["a"],
      explanation: "Slow practice lets you feel the rhythm.",
    },
  })),
};

const fakeAuthor: FakeAgent = {
  fixture: fileURLToPath(new URL("fixtures/author.jsonl", import.meta.url)),
  outputs: [
    {
      "out/L0.md": LESSON,
      // JSON is YAML too.
      "out/questions.yaml": JSON.stringify(QUESTIONS),
      "sources.json": "[]",
    },
  ],
  // Long enough to look at a part while it runs.
  delayMs: 1500,
};

/** Adds the course with two lessons still to write, in its own Git repository. */
async function addCourse(root: string, env: ReturnType<typeof smokeEnv>) {
  const folder = join(root, "swimming-mini");
  await cp(new URL("../fixtures/rigs/swimming-mini/", import.meta.url), folder, {
    recursive: true,
  });
  await rm(join(folder, "nodes", "breathing-overview"), { recursive: true });
  await appendFile(join(folder, "curriculum.yaml"), SECOND_CHAPTER);
  const manifest = join(folder, "rig.yaml");
  const text = await readFile(manifest, "utf8");
  await writeFile(manifest, text.replace(/^phases:[\s\S]*$/m, PHASES));
  await execa(process.execPath, [cli, "validate", folder], { env });
  await execa(process.execPath, [cli, "add", folder], { env });
  // The course names a folder of notes, and nothing is written until the learner has added it.
  const notes = join(root, "coaching-notes");
  await mkdir(notes);
  await execa(process.execPath, [cli, "sources", "add", "coaching-notes", "--local", notes], {
    env,
  });
  const git = (...args: string[]) => execa("git", args, { cwd: folder, env });
  await git("init", "-b", "main");
  await git("add", "--", ".");
  await git("commit", "-m", "Add a course");
}

function setup() {
  const url = process.env.LEARN_RIG_E2E_URL;
  const root = process.env.LEARN_RIG_E2E_ROOT;
  if (!url || !root) throw new Error("The build server is unavailable");
  return { url, root };
}

/** Calls the API as the page does, with the token the page keeps. */
function api(page: Page, path: string, body?: unknown) {
  return page.evaluate(
    async ([target, json]) => {
      const token = sessionStorage.getItem("learn-rig.session-token");
      const response = await fetch(target, {
        method: json === undefined ? "GET" : "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(json === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(json === undefined ? {} : { body: json }),
      });
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
      return response.json();
    },
    [path, body === undefined ? undefined : JSON.stringify(body)] as const,
  );
}

test.describe("a build in the app", () => {
  // Each test has a server and a course of its own.
  test.describe.configure({ mode: "parallel", timeout: 150_000 });
  let stop: Awaited<ReturnType<typeof startServer>> | undefined;
  test.beforeEach(async () => {
    stop = await startServer(addCourse, fakeAuthor);
  });
  test.afterEach(async () => {
    await stop?.();
    stop = undefined;
  });

  test("shows each part, opens a lesson during the build, pauses, continues and finishes", async ({
    page,
  }) => {
    await page.goto(setup().url);
    await page.getByRole("link", { name: title }).click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await page.goto(new URL(`/courses/${uuid}?view=list`, page.url()).href);
    await expect(page.getByText(first)).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(`^${first}`) })).toHaveCount(0);

    const build = await api(page, "/api/jobs", {
      op: "build",
      rig: uuid,
      args: { pauseAfterPart: true },
    });
    // The page learns of a build from its next question, or at once when it gets the focus.
    await page.reload();
    const panel = page.locator('[data-pattern="build-status"]');
    await expect(panel.getByText("Writing your course")).toBeVisible(partWait);
    await expect(panel.getByText(/^Stage 1 of 2 · 2 of 4 lessons$/)).toBeVisible(partWait);
    await expect(panel.getByTestId("now-line")).toContainText(first, partWait);
    const chip = page.getByRole("banner").locator('[data-pattern="build-indicator"]');
    await expect(chip).toHaveAccessibleName(`Building ${title}: 2 of 4 lessons`);

    // The first part ends and the build waits for the learner.
    await expect(panel.getByRole("button", { name: "Continue" })).toBeVisible(partWait);
    await expect(panel.getByText("This stage is ready to read.", { exact: false })).toBeVisible();
    await expect(chip).toHaveAccessibleName(`${title} is paused`);
    const lesson = page.getByRole("link", { name: new RegExp(`^${first}`) });
    await expect(lesson).toBeVisible(partWait);

    // The header still fits a phone, with room to hide the paused build.
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(chip).toBeVisible();
    const hide = page.getByRole("button", { name: `Hide the paused build of ${title}` });
    // A trial click fails when something else covers the target.
    const banner = page.getByRole("banner");
    for (const item of [
      chip,
      hide,
      banner.getByRole("link", { name: "Review" }),
      banner.getByTestId("journey-chip"),
      banner.getByRole("button", { name: "Settings and more" }),
    ])
      await item.click({ trial: true });
    await page.screenshot({ path: test.info().outputPath("phone.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.setViewportSize({ width: 1280, height: 720 });

    await panel.getByRole("switch", { name: "Pause after each stage so I can review it" }).click();
    await panel.getByRole("button", { name: "Continue" }).click();
    await expect(panel.getByText("Writing your course")).toBeVisible(partWait);
    await expect(panel.getByTestId("now-line")).toContainText(second, partWait);

    // The course stays usable: read the first lesson while the second is written.
    await lesson.click();
    await expect(page.getByRole("heading", { level: 1, name: first })).toBeVisible();
    await expect(chip).toHaveAccessibleName(`Building ${title}: 3 of 4 lessons`);

    await expect(page.getByText(`${title} is ready to study.`, { exact: true })).toBeVisible(
      partWait,
    );
    await expect(chip).toHaveCount(0);
    await page.getByRole("button", { name: "Open course" }).click();
    await expect(page).toHaveURL(new RegExp(`/courses/${uuid}`));
    await expect(panel).toHaveCount(0);

    // The task shows what each stage did, and leads to the lesson it wrote.
    await page.goto(new URL(`/activity/${build.id}`, page.url()).href);
    const stages = page.getByRole("list", { name: "Stages" });
    await stages.getByText("Breathing", { exact: true }).click();
    await expect(page).toHaveURL(/\?step=[0-9A-Z]{26}$/);
    const written = stages.getByRole("list", { name: "Steps" });
    await expect(written.getByText(first)).toBeVisible();
    await expect(page.getByTestId("times")).toHaveText(/ of work$/);
    await page.getByText("How this runs", { exact: true }).click();
    await expect(page.getByText("Claude Code 2.", { exact: false })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText("$");
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await audit(page, "main");
      await page.screenshot({ path: test.info().outputPath(`task-${theme}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 320, height: 740 });
    await page.screenshot({ path: test.info().outputPath("task-phone.png"), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    // The address of a stage opens the same page with that stage open.
    const step = new URL(page.url()).searchParams.get("step");
    await page.goto(new URL(`/activity/${step}`, page.url()).href);
    await expect(page).toHaveURL(new RegExp(`/activity/${build.id}\\?step=${step}$`));
    await written.getByRole("link", { name: "Open lesson" }).click();
    await expect(page.getByRole("heading", { level: 1, name: first })).toBeVisible();
  });

  test("shows a build that was started in a terminal", async ({ page }) => {
    const { url, root } = setup();
    await page.goto(url);
    await expect(page.getByRole("link", { name: title })).toBeVisible();
    const env = { ...smokeEnv(root), ...withPathFirst(join(root, "fake-claude", "bin")) };
    const build = execa(process.execPath, [cli, "build", join(root, "swimming-mini")], {
      env,
      reject: false,
    });
    const chip = page.getByRole("banner").locator('[data-pattern="build-indicator"]');
    // The page asks every 30 seconds while nothing is built, and at once when it gets the focus.
    await expect(async () => {
      await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
      await expect(chip).toHaveAccessibleName(new RegExp(`^Building ${title}`), { timeout: 1000 });
    }).toPass({ timeout: 35_000 });
    await chip.click();
    const panel = page.locator('[data-pattern="build-status"]');
    await expect(panel.getByText("Press Ctrl+C there to stop it", { exact: false })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Stop building" })).toHaveCount(0);
    const result = await build;
    expect(result.exitCode, result.stderr).toBe(0);
    await expect(page.getByText(`${title} is ready to study.`, { exact: true })).toBeVisible(
      partWait,
    );
    await expect(chip).toHaveCount(0);
    const lesson = join(root, "swimming-mini", "nodes", "feel-the-water", "L0.md");
    expect(await readFile(lesson, "utf8")).toContain("status: draft");
  });
});
