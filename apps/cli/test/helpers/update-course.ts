import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRig, parseJobLog, type Rig, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import type { AgentEventDraft } from "@learn-rig/runner";
import { afterEach, beforeEach, expect } from "vitest";
import {
  type CourseOptions,
  courseFiles,
} from "../../../../packages/contract/test/helpers/course.js";
import { makeCourseRepo } from "../../../../packages/runner/test/helpers/course-repo.js";
import type { TempRig } from "../../../../packages/runner/test/helpers/temp-repo.js";
import {
  usageEvent,
  type Workspace,
  workspaceAgent,
} from "../../../../packages/runner/test/helpers/test-ops.js";
import {
  type FakeWeb,
  fakeWeb,
  goodPages,
  isNotesRun,
  matchNotes,
  propose,
  topicsIn,
} from "../../../../packages/runner/test/helpers/web.js";
import type { Prompter } from "../../src/prompts.js";
import { rig, tempDir } from "./io.js";

/** An approved garden course and an agent that proposes changes to it (FEAT-030). */

export const PARTS = [
  { id: "l0-all", title: "First look", op: "author", args: { level: "L0" } },
  { id: "l1-stems", title: "Stems", op: "author", args: { level: "L1", tracks: ["stems"] } },
];

export let repo: TempRig;
export let web: FakeWeb;
export let home: string;

/** A fresh home and web for each test of the file, and the course removed after it. */
export function freshCourse(): void {
  beforeEach(() => {
    web = fakeWeb();
    home = tempDir("learn-rig-home-");
  });
  afterEach(async () => repo.cleanup());
}

export async function start(options: CourseOptions & { notes?: boolean } = {}): Promise<void> {
  const { notes = false, ...rest } = options;
  const course = { status: "approved" as const, parts: PARTS, ...rest };
  const manifest = JSON.parse(courseFiles(course)["rig.yaml"] as string);
  if (notes) manifest.sourcePolicy.local = ["my-notes"];
  repo = await makeCourseRepo(course, { "rig.yaml": JSON.stringify(manifest) });
  if (notes) {
    const folder = tempDir("learn-rig-notes-");
    writeFileSync(join(folder, "week-1.md"), "What went wrong in my first bed.\n");
    await rig(["sources", "add", "my-notes", "--local", folder], { homedir: home });
  }
}

export const COMPOST =
  "changes:\n  - type: add\n    track: c1\n    node: { id: compost, title: Compost, summary: Food for soil. }\n";

export interface Run {
  readonly kind: "outline" | "closed" | "web" | "notes";
  readonly topics: number;
  readonly text: string;
}
export function agent(
  changes: string | undefined = COMPOST,
  chapter?: (ws: Workspace, call: number) => AgentEventDraft[] | undefined,
) {
  const runs: Run[] = [];
  let searches = 0;
  const adapter = workspaceAgent((ws) => {
    const note = existsSync(join(ws.dir, "note.md")) ? ws.read("note.md").trim() : "";
    if (!existsSync(join(ws.dir, "topics.json"))) {
      const open = existsSync(join(ws.dir, "outline.yaml"));
      runs.push({ kind: open ? "outline" : "closed", topics: 0, text: note });
      if (changes !== undefined) ws.write("change-set.yaml", changes);
      return [usageEvent(0.2)];
    }
    const topics = topicsIn(ws);
    const kind = isNotesRun(ws) ? "notes" : "web";
    runs.push({ kind, topics: topics.length, text: ws.read("topics.json") });
    if (kind === "notes") return matchNotes(ws);
    const special = chapter?.(ws, searches++);
    if (special !== undefined) return special;
    for (const { id } of topics) propose(web, ws, id, goodPages(id));
    return [usageEvent(0.1)];
  });
  return { adapter, runs, kinds: () => runs.map(({ kind }) => kind) };
}
export type Agent = ReturnType<typeof agent>;

export const call = (args: readonly string[], { adapter }: Agent = agent(), prompter?: Prompter) =>
  rig(args, {
    env: repo.env as Record<string, string>,
    homedir: home,
    services: { adapter, openWeb: web.env },
    ...(prompter === undefined ? {} : { prompter }),
  });
export const revise = (scripted: Agent, ...args: string[]) =>
  call(["revise", repo.rigDir, ...args], scripted);

export async function course(): Promise<Rig> {
  const loaded = await loadRig(await createFsReader(repo.rigDir));
  if (loaded.rig === undefined) throw new Error("the course does not load");
  const errors = validateRig(loaded.rig).filter((d) => d.severity === "error");
  expect(errors).toEqual([]);
  return loaded.rig;
}
export const pending = async () => (await course()).curriculum?.pendingChangeSet;
export const logs = () => {
  const jobs = join(home, "learn-rig", "jobs");
  return readdirSync(jobs)
    .filter((name) => name.endsWith(".jsonl"))
    .sort()
    .map((name) => parseJobLog(readFileSync(join(jobs, name), "utf8")).events[0])
    .map((event) => (event?.type === "job_start" ? event : undefined));
};
export const nothingFound = (ws: Workspace) => {
  for (const { id } of topicsIn(ws)) propose(web, ws, id, []);
  return [usageEvent(0.1)];
};
export const RAISED = "updated this rig to Rig Contract 1.4 so it can hold planned changes";
export const tree = () => repo.git("rev-parse", "HEAD^{tree}");
