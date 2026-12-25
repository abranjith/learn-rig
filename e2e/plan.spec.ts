import { appendFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { execa } from "execa";
import { audit } from "./audit.js";
import { cli, type FakeAgent, smokeEnv, startServer } from "./serve-setup.js";

const title = "Freestyle swimming";
const uuid = "961bdf88-39d4-47ad-939b-e842f6cd7125";
const partWait = { timeout: 45_000 };
const removed = "Glide after each pull";
const first = "Why freestyle feels breathless";
const site = "www.a-very-long-name-for-a-site-about-swimming-lessons.example.org";
const question = "Do you swim in open water?";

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
        title: Feel the water
        role: overview
      - id: glide
        title: ${removed}
      - id: kick
        title: Kick from the hips
      - id: water-boss
        title: Plan a drill session
        role: boss
`;
/** Two of the learner's own notes for a topic, so approving opens no page on the web. */
const planned = ["breathing", "drills"]
  .map(
    (name) => `  - id: ${name}-notes
    via: { type: local, source: coaching-notes, path: ${name}.md }
    title: "Notes on ${name}"
    mediaType: text/markdown
    why: "The club's own words about ${name}."
    openedAt: 2026-12-23T10:00:00Z
    chars: 2000
`,
  )
  .join("");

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
/** What the server says about a set of changes that removes a topic. */
const update = {
  note: "Drop the glide.",
  chapters: [
    {
      id: "water-feel",
      title: "Water feel",
      status: "changed",
      reordered: false,
      deeper: [],
      topics: [
        {
          id: "glide",
          title: removed,
          role: "concept",
          status: "removed",
          levels: [],
          requires: [],
          planned: [],
        },
      ],
    },
  ],
  attention: [],
  leftOut: [],
  sites: [],
  parts: [],
  size: { chapters: 0, topics: 0, lessons: 0, challenges: 0 },
  openWebChange: false,
  problems: [],
};
const fakeAuthor: FakeAgent = {
  fixture: fileURLToPath(new URL("fixtures/author.jsonl", import.meta.url)),
  outputs: [
    {
      "out/L0.md": LESSON,
      "out/questions.yaml": JSON.stringify(QUESTIONS),
      "sources.json": "[]",
    },
  ],
  delayMs: 1000,
};

/** Adds a proposed, researched course with lessons to write in each of its two parts. */
async function addCourse(root: string, env: ReturnType<typeof smokeEnv>) {
  const folder = join(root, "swimming-mini");
  await cp(new URL("../fixtures/rigs/swimming-mini/", import.meta.url), folder, {
    recursive: true,
  });
  await rm(join(folder, "nodes", "breathing-overview"), { recursive: true });
  const curriculum = join(folder, "curriculum.yaml");
  await appendFile(curriculum, SECOND_CHAPTER);
  await writeFile(
    curriculum,
    (await readFile(curriculum, "utf8")).replace("status: approved", "status: proposed"),
  );
  const manifest = join(folder, "rig.yaml");
  await writeFile(
    manifest,
    (await readFile(manifest, "utf8"))
      .replace("contract: ^1.0.0", "contract: ^1.3.0")
      .replace("  local: [coaching-notes]\n", `$&  web:\n    domains: [${site}]\n`)
      .replace(/^phases:[\s\S]*$/m, PHASES),
  );
  await writeFile(join(folder, "research.yaml"), `questions:\n  - ${question}\n`);
  for (const topic of ["breathing-overview", "feel-the-water", "glide", "kick"]) {
    await mkdir(join(folder, "nodes", topic), { recursive: true });
    await writeFile(
      join(folder, "nodes", topic, "sources.yaml"),
      `records: []\nplanned:\n${planned}`,
    );
  }
  for (const topic of ["exhale-underwater", "side-breathing"])
    await appendFile(join(folder, "nodes", topic, "sources.yaml"), `planned:\n${planned}`);
  const notes = join(root, "coaching-notes");
  await mkdir(notes);
  for (const name of ["breathing", "drills"])
    await writeFile(join(notes, `${name}.md`), `# ${name}\n\n${"Swim slowly. ".repeat(160)}\n`);
  await execa(process.execPath, [cli, "sources", "add", "coaching-notes", "--local", notes], {
    env,
  });
  await execa(process.execPath, [cli, "validate", folder], { env });
  await execa(process.execPath, [cli, "add", folder], { env });
  const git = (...args: string[]) => execa("git", args, { cwd: folder, env });
  await git("init", "-b", "main");
  await git("add", "--", ".");
  await git("commit", "-m", "Add a course");
}

/** Opens the plan as a learner does, from Home and the course page. */
async function openPlan(page: Page) {
  const url = process.env.LEARN_RIG_E2E_URL;
  if (!url) throw new Error("The plan server is unavailable");
  await page.goto(url);
  await page.getByRole("link", { name: title }).click();
  await page.getByRole("link", { name: "Review the plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Plan for ${title}` })).toBeVisible();
}

const main = (page: Page) => page.getByRole("main");
const chapter = (page: Page) => main(page).getByText("Water feel", { exact: true });
const commits = async () => {
  const root = process.env.LEARN_RIG_E2E_ROOT;
  if (!root) throw new Error("The plan server is unavailable");
  const { stdout } = await execa("git", ["log", "--format=%s"], {
    cwd: join(root, "swimming-mini"),
    env: smokeEnv(root),
  });
  return stdout.split("\n");
};

test.describe("the plan page", () => {
  // Each test has a server and a course of its own.
  test.describe.configure({ mode: "parallel", timeout: 150_000 });
  test.use({ actionTimeout: 15_000 });
  let stop: Awaited<ReturnType<typeof startServer>> | undefined;
  test.beforeEach(async () => {
    stop = await startServer(addCourse, fakeAuthor);
  });
  test.afterEach(async () => {
    await stop?.();
    stop = undefined;
  });

  test("changes a plan, undoes it, approves it, reviews a part and finishes", async ({ page }) => {
    await openPlan(page);
    const state = page.getByTestId("plan-state");
    await expect(state).toHaveText("Draft");
    // An answer can be written at any time, and is still there after a reload.
    const answer = page.getByRole("textbox", { name: question, exact: true });
    await answer.fill("Only in summer.");
    await page.reload();
    await expect(answer).toHaveValue("Only in summer.");
    await expect(page.getByRole("button", { name: "Update the plan", exact: true })).toBeEnabled();
    await expect(page.getByText("You have 1 answer the agent hasn't seen.")).toBeVisible();
    await answer.fill("");
    await expect(page.getByText("You have 1 answer the agent hasn't seen.")).toHaveCount(0);

    // Remove a topic, and take it back.
    await chapter(page).click();
    const menu = page.getByRole("button", { name: `Edit ${removed}`, exact: true });
    await menu.click();
    await page.getByRole("menuitem", { name: "Remove topic" }).click();
    await expect(page.getByText("Plan updated.", { exact: true })).toBeVisible(partWait);
    await expect(menu).toHaveCount(0);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByText("Your change was undone.", { exact: true })).toBeVisible(partWait);
    await expect(menu).toBeVisible();
    expect(await commits()).toHaveLength(3);

    await page.getByRole("button", { name: `Block ${site}` }).click();
    await expect(page.getByRole("button", { name: `Allow ${site}` })).toBeEnabled(partWait);

    await page.getByRole("switch", { name: "Pause after each stage so I can review it" }).click();
    await page.getByRole("button", { name: "Approve and build" }).click();
    await expect(page.getByText(/^Stage 1 of 2 · /)).toBeVisible(partWait);
    await expect(state).toHaveText("Building", partWait);
    await expect(page.getByText("This stage is ready to read.", { exact: false })).toBeVisible(
      partWait,
    );
    await expect(state).toHaveText("Approved", partWait);

    // Read the finished lesson, then come back.
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: title })
      .click();
    await page.getByRole("radio", { name: "List", exact: true }).click();
    await page.getByRole("link", { name: new RegExp(`^${first}`) }).click();
    await expect(page.getByRole("heading", { level: 1, name: first })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: title })
      .click();
    await page.getByRole("link", { name: "View plan" }).click();

    await page.getByRole("switch", { name: "Pause after each stage so I can review it" }).click();
    await page.getByRole("button", { name: "Continue building" }).click();
    await expect(page.getByText("Your course is ready.", { exact: true })).toBeVisible(partWait);
    await expect(state).toHaveText("Complete");
    await main(page).getByRole("link", { name: "Open the course" }).click();
    await expect(page).toHaveURL(new RegExp(`/courses/${uuid}`));
  });

  test("is usable on a phone, in both themes and with a keyboard only", async ({ page }) => {
    await openPlan(page);
    await page.emulateMedia({ reducedMotion: "reduce" });

    // Open a chapter, remove a topic and undo it without a mouse.
    const summary = main(page).locator("summary").filter({ hasText: "Water feel" });
    await summary.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("button", { name: `Edit ${removed}`, exact: true });
    await menu.focus();
    await page.keyboard.press("Enter");
    const remove = page.getByRole("menuitem", { name: "Remove topic" });
    await expect(remove).toBeVisible();
    for (let i = 0; i < 8 && !(await remove.evaluate((el) => el === document.activeElement)); i++)
      await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    await expect(undo).toBeVisible(partWait);
    await expect(page.locator(":focus")).toHaveAttribute("aria-haspopup", "menu");
    await undo.focus();
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible(partWait);

    const audits = async (name: string) => {
      for (const theme of ["light", "dark"] as const) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
        }, theme);
        await audit(page, "main");
        await page.screenshot({
          path: test.info().outputPath(`${name}-${theme}.png`),
          fullPage: true,
        });
      }
    };
    await audits("draft");

    await page.setViewportSize({ width: 360, height: 780 });
    const width = () => page.evaluate(() => document.documentElement.scrollWidth);
    expect(await width()).toBe(360);
    const topic = await main(page).getByText(removed, { exact: true }).first().boundingBox();
    const button = await menu.boundingBox();
    expect(Math.abs((topic?.y ?? 0) - (button?.y ?? 0))).toBeLessThan(44);
    expect(button?.width).toBeGreaterThanOrEqual(44);
    expect(button?.height).toBeGreaterThanOrEqual(44);
    const approve = page.getByRole("button", { name: "Approve and build" });
    const ask = page.getByRole("button", { name: "Ask for changes", exact: true });
    expect((await approve.boundingBox())?.y).toBeLessThan((await ask.boundingBox())?.y ?? 0);
    await audits("phone");
    await ask.click();
    const dialog = page.getByRole("dialog", { name: "Ask for changes" });
    await expect(dialog).toBeVisible();
    expect(await width()).toBe(360);
    const box = await dialog.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Approve with the keyboard, and look at the paused build.
    await page.getByRole("switch", { name: "Pause after each stage so I can review it" }).focus();
    await page.keyboard.press("Space");
    await approve.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("This stage is ready to read.", { exact: false })).toBeVisible(
      partWait,
    );
    await expect(page.getByTestId("plan-state")).toHaveText("Approved", partWait);
    expect(await width()).toBe(360);
    await audits("paused");

    // An approved course with changes that wait for the learner.
    await page.route(`**/api/rigs/${uuid}/plan`, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.update = update;
      await route.fulfill({ response, json });
    });
    await page.reload();
    await expect(page.getByTestId("plan-state")).toHaveText("Changes to review");
    const changes = page.getByRole("region", { name: "Changes to your course" });
    await changes.locator("summary").first().click();
    await expect(changes.getByText(removed, { exact: true })).toBeVisible();
    expect(await width()).toBe(360);
    await audits("changes");
  });
});
