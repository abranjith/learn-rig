// @module-tag git
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkNames, loadRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import type { AgentEventDraft } from "@learn-rig/runner";
import { beforeEach, describe, expect, it } from "vitest";
import { usageEvent, type Workspace } from "../../../packages/runner/test/helpers/test-ops.js";
import {
  type FakeWeb,
  fakeWeb,
  goodPages,
  isNotesRun,
  matchNotes,
  propose,
  researchAgent,
} from "../../../packages/runner/test/helpers/web.js";
import { type GitRig, gitRig } from "./helpers/git-rig.js";
import { rig, tempDir } from "./helpers/io.js";

const TWO_CHAPTERS = `  - id: starts
    title: Starting well
    nodes:
      - { id: starts-overview, title: Starts at a glance, role: overview }
      - { id: starts-boss, title: Starts review, role: boss, requires: [starts-overview] }
`;

let repo: GitRig;
let web: FakeWeb;
let home: string;
beforeEach(async () => {
  repo = await gitRig();
  appendFileSync(join(repo.rigDir, "curriculum.yaml"), TWO_CHAPTERS);
  await repo.git("commit", "-qam", "two chapters");
  web = fakeWeb();
  home = tempDir("learn-rig-home-");
  await rig(["sources", "add", "coaching-notes", "--local", home], { homedir: home });
});

/** An agent run that ends in an error. */
const FAILED: AgentEventDraft[] = [
  { type: "error", code: "agent_failed", message: "it broke", retryable: false },
];

type Special = Parameters<typeof researchAgent>[1];
/** The flag that agrees to the names of this search: the course has a folder of the learner's own. */
async function agreement(args: readonly string[] = []): Promise<string[]> {
  const { rig: loaded } = await loadRig(await createFsReader(repo.rigDir));
  if (loaded === undefined) throw new Error("the course does not load");
  const tracks = args.filter((_, index) => args[index - 1] === "--track");
  const scope = { for: "sources", ...(tracks.length === 0 ? {} : { chapters: tracks }) } as const;
  return ["--share-names", (await checkNames(loaded, scope, {})).digest];
}
async function research(args: readonly string[] = [], special?: Special) {
  const adapter = researchAgent(web, special);
  const services = { adapter, openWeb: web.env };
  const command = ["research", repo.rigDir, ...args, ...(await agreement(args))];
  return { ...(await rig(command, { env: repo.env, homedir: home, services })), adapter };
}
const subjects = async () =>
  (await repo.git("log", "--format=%s")).split("\n").filter((line) => line.startsWith("rig "));
const noPages = (chapter: string) => (ws: Workspace, topics: { id: string }[]) => {
  if (!ws.read("topics.json").includes(`"title": "${chapter}"`)) return undefined;
  for (const { id } of topics) propose(web, ws, id, []);
  return [usageEvent(0.1)];
};

describe("rig research", { timeout: 60_000 }, () => {
  it("raises the range once, then makes one commit per chapter", async () => {
    const before = readFileSync(join(repo.rigDir, "rig.yaml"), "utf8");
    const curriculum = readFileSync(join(repo.rigDir, "curriculum.yaml"), "utf8");
    const lesson = join(repo.rigDir, "nodes/side-breathing/L0.md");
    const lessonBefore = readFileSync(lesson, "utf8");
    const first = await research();
    expect(first.err).toBe("");
    expect(first.code).toBe(0);
    expect(await subjects()).toHaveLength(3);
    expect((await subjects()).at(-1)).toBe("rig plan-edit: raise the contract range to ^1.3.0");
    // Only the names the learner agreed to are shared, so the general notice would be wrong.
    expect(first.out).not.toContain("summaries may appear in web searches");
    expect(first.out).toContain("Freestyle breathing: saved");
    expect(first.out).toContain("Starting well: saved");
    expect(first.out).toContain(
      "Sites waiting for approval:\n  one.example.org\n  two.example.com\n",
    );
    expect(first.out).not.toContain("Topics that need more sources");
    // Only the range changed: the policy, the outline and the lessons are as they were.
    expect(readFileSync(join(repo.rigDir, "rig.yaml"), "utf8")).toBe(
      before.replace("^1.0.0", "^1.3.0"),
    );
    expect(readFileSync(join(repo.rigDir, "curriculum.yaml"), "utf8")).toBe(curriculum);
    expect(readFileSync(lesson, "utf8")).toBe(lessonBefore);

    const second = await research();
    expect(second.code).toBe(0);
    expect(second.out).toContain("Every topic has sources.");
    expect(second.out).toContain("--track <chapter>");
    expect(second.adapter.calls).toHaveLength(0);

    const again = await research(["--track", "starts", "--track", "starts"]);
    expect(again.code).toBe(0);
    expect(again.adapter.calls).toHaveLength(2);
    // The same pages were found, so there is nothing new to save; and the range stays.
    expect((await subjects()).filter((line) => line.includes("plan-edit"))).toHaveLength(1);
  });

  it("then matches the learner's notes for the chapters it covered", async () => {
    writeFileSync(join(home, "week-1.md"), "PRIVATE-NOTE-TEXT\n");
    const fits: Special = (ws) => (isNotesRun(ws) ? matchNotes(ws, ["side-breathing"]) : undefined);
    const first = await research([], fits);
    expect(first.err).toBe("");
    expect(await subjects()).toHaveLength(4);
    expect((await subjects())[0]).toBe("rig research: your notes for freestyle-breathing");
    const again = await research(["--track", "starts"], fits);
    const runs = again.adapter.calls.map(({ profile }) => profile);
    expect(runs.map(({ web }) => web.open)).toEqual([true, false]);
    expect(runs.map(({ localSources }) => localSources.length)).toEqual([0, 1]);
  });

  it("on an approved course the new sites wait until rig approve opens their pages", async () => {
    await research();
    const options = { env: repo.env, homedir: home, services: { openWeb: web.env } };
    const waiting = await rig(["plan", repo.rigDir], options);
    expect(waiting.out).toContain("one.example.org: 4 topics, waiting for approval");
    const approved = await rig(["approve", repo.rigDir], options);
    expect(approved.code).toBe(0);
    expect(approved.out).toContain("sites below it:\n  one.example.org\n  two.example.com\n");
    const plan = await rig(["plan", repo.rigDir], options);
    expect(plan.out).toContain("one.example.org: 4 topics\n");
  });

  it("says which chapters' notes were not matched", async () => {
    const result = await research([], (ws) => {
      return isNotesRun(ws) ? FAILED : undefined;
    });
    expect(result.code).toBe(1);
    expect(result.out).toContain("Starting well: saved");
    expect(result.err).toContain("Your own notes were not matched for: ");
    expect(result.err).toContain("--track starts");
  });

  it("exits 1 when a chapter failed, and says how to try again", async () => {
    const result = await research([], noPages("Starting well"));
    expect(result.code).toBe(1);
    expect(result.out).toContain("Freestyle breathing: saved");
    expect(result.out).toContain("Starting well: not saved (no page could be used");
    expect(result.out).toContain("Topics that need more sources:\n  Starts at a glance");
    expect(result.err).toContain(`rig research ${repo.rigDir}\``);
    const redo = await research(
      ["--track", "starts", "--track", "freestyle-breathing"],
      noPages("Starting well"),
    );
    expect(redo.err).toContain(`rig research ${repo.rigDir} --track starts\``);
  });

  it("exits 0 with short topics, and lists them", async () => {
    const result = await research([], (ws, topics) => {
      if (isNotesRun(ws)) return undefined;
      for (const { id } of topics) {
        propose(web, ws, id, id === "side-breathing" ? goodPages(id).slice(1) : goodPages(id));
      }
      return [usageEvent(0.1)];
    });
    expect(result.code).toBe(0);
    expect(result.out).toContain("Topics that need more sources:\n  Breathe to the side");
  });

  it("refuses an unknown chapter before anything runs", async () => {
    const result = await research(["--track", "nope"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain('no chapter "nope"; its chapters are freestyle-breathing, starts');
    expect(await subjects()).toEqual([]);
  });

  it("--dry-run lists the range change and the chapters, and runs nothing", async () => {
    const result = await research(["--dry-run"]);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.out).toContain("would raise the contract range from ^1.0.0 to ^1.3.0");
    expect(result.out).toContain("Freestyle breathing: 3 topics");
    expect(result.out).toContain("Starting well: 1 topic\n");
    expect(result.out).not.toContain("problems (");
    expect(result.adapter.calls).toHaveLength(0);
    expect(await subjects()).toEqual([]);
    expect(await repo.git("status", "--porcelain")).toBe("");
  });

  it("--json prints one object, also with nothing to do", async () => {
    const first = JSON.parse((await research(["--json"])).out);
    expect(first).toMatchObject({
      jobs: [
        { op: "plan-edit", commits: 1 },
        { op: "research", commits: 2 },
        { op: "research", commits: 0 },
      ],
      shortTopics: [],
      waitingSites: ["one.example.org", "two.example.com"],
    });
    expect(JSON.parse((await research(["--json"])).out)).toMatchObject({ jobs: [] });
  });

  it("does not raise the range for a run that can't start", async () => {
    const result = await rig(["research", repo.rigDir, ...(await agreement())], {
      env: repo.env,
      services: { adapter: researchAgent(web), openWeb: web.env },
    });
    expect(result.code).toBe(3);
    expect(result.err).toContain("coaching-notes");
    expect(await subjects()).toEqual([]);
  });

  it("stores sources that load again", async () => {
    await research();
    const loaded = await loadRig(await createFsReader(repo.rigDir));
    expect(loaded.diagnostics.filter(({ severity }) => severity === "error")).toEqual([]);
    expect(loaded.rig?.content.get("starts-overview")?.planned).toHaveLength(2);
  });
});
