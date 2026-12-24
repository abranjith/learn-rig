// @module-tag git
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRig, parseJobLog, type Rig, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import type { AgentEventDraft } from "@learn-rig/runner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { courseFiles } from "../../../packages/contract/test/helpers/course.js";
import { makeCourseRepo } from "../../../packages/runner/test/helpers/course-repo.js";
import type { TempRig } from "../../../packages/runner/test/helpers/temp-repo.js";
import {
  usageEvent,
  type Workspace,
  workspaceAgent,
} from "../../../packages/runner/test/helpers/test-ops.js";
import {
  type FakeWeb,
  fakeWeb,
  goodPages,
  isNotesRun,
  matchNotes,
  propose,
  topicsIn,
} from "../../../packages/runner/test/helpers/web.js";
import { rig, tempDir } from "./helpers/io.js";

/** `rig revise` on a proposed plan: the outline, then the sources, in one parent job (FEAT-025). */

const TOPICS = ["roots-overview", "soil", "water", "seeds", "stems-overview", "shoots"];
const ALL = [...TOPICS, "leaves", "fruit-overview", "harvest"];
const planned = Object.fromEntries(ALL.map((id) => [id, [`https://www.example.org/${id}`]]));

let repo: TempRig;
let web: FakeWeb;
let home: string;
beforeEach(() => {
  web = fakeWeb();
  home = tempDir("learn-rig-home-");
});
afterEach(async () => repo.cleanup());

/** The course; with `notes`, one with a folder of the learner's own. */
async function start(notes = false): Promise<void> {
  const manifest = JSON.parse(courseFiles({ planned })["rig.yaml"] as string);
  if (notes) manifest.sourcePolicy.local = ["my-notes"];
  repo = await makeCourseRepo({ planned }, { "rig.yaml": JSON.stringify(manifest) });
  if (notes) {
    const folder = tempDir("learn-rig-notes-");
    writeFileSync(join(folder, "week-1.md"), "What went wrong in my first bed.\n");
    await rig(["sources", "add", "my-notes", "--local", folder], { homedir: home });
  }
}

type Outline = { tracks: { nodes: Record<string, unknown>[] }[] };
const outline = (ws: Workspace, change: (nodes: Record<string, unknown>[]) => void) => {
  const value = JSON.parse(ws.read("curriculum.yaml")) as Outline;
  change(value.tracks[0]?.nodes ?? []);
  ws.write("curriculum.yaml", JSON.stringify(value));
};
const addCompost = (ws: Workspace) =>
  outline(ws, (nodes) =>
    nodes.splice(1, 0, { id: "compost", title: "Compost", summary: "Food for the soil." }),
  );
const ask = (ws: Workspace, topics: string[]) =>
  ws.write("research-requests.json", JSON.stringify({ topics }));

interface Behavior {
  readonly chapter?: (ws: Workspace) => AgentEventDraft[] | undefined;
  readonly notes?: (ws: Workspace) => AgentEventDraft[];
}
function agent(revise: (ws: Workspace) => void, behavior: Behavior = {}) {
  const runs: { kind: string; topics: string[]; note: string }[] = [];
  const adapter = workspaceAgent((ws) => {
    const note = ws.read("note.md").trim();
    if (existsSync(join(ws.dir, "interview.json"))) {
      runs.push({ kind: "outline", topics: [], note });
      revise(ws);
      return [{ type: "text", text: note }, usageEvent(0.2)];
    }
    const topics = topicsIn(ws).map(({ id }) => id);
    runs.push({ kind: isNotesRun(ws) ? "notes" : "web", topics, note });
    if (isNotesRun(ws)) return (behavior.notes ?? matchNotes)(ws);
    const special = behavior.chapter?.(ws);
    if (special !== undefined) return special;
    for (const id of topics) propose(web, ws, id, goodPages(id));
    return [usageEvent(0.1)];
  });
  return { adapter, runs };
}
const revise = (adapter: ReturnType<typeof agent>["adapter"], note: string, ...flags: string[]) =>
  rig(["revise", repo.rigDir, note, ...flags], {
    env: repo.env as Record<string, string>,
    homedir: home,
    services: { adapter, openWeb: web.env },
  });
async function course(): Promise<Rig> {
  const loaded = await loadRig(await createFsReader(repo.rigDir));
  if (loaded.rig === undefined) throw new Error("the course does not load");
  expect(validateRig(loaded.rig).filter((d) => d.severity === "error")).toEqual([]);
  return loaded.rig;
}
const urls = async (topic: string) =>
  ((await course()).content.get(topic)?.planned ?? []).map(({ via }) =>
    via.type === "web" ? via.url : via.type,
  );
const subjects = async () =>
  (await repo.git("log", "--format=%s")).split("\n").filter((line) => line.startsWith("rig "));
const starts = () => {
  const jobs = join(home, "learn-rig", "jobs");
  return readdirSync(jobs)
    .filter((name) => name.endsWith(".jsonl"))
    .sort()
    .map((name) => parseJobLog(readFileSync(join(jobs, name), "utf8")).events[0])
    .map((event) => (event?.type === "job_start" ? event : undefined));
};
const nothingFound = (ws: Workspace) => {
  for (const { id } of topicsIn(ws)) propose(web, ws, id, []);
  return [usageEvent(0.1)];
};

describe("rig revise with research", { timeout: 90_000 }, () => {
  it("finds sources for a new topic only, in one parent job, and says how to undo it", async () => {
    await start();
    const before = await repo.git("rev-parse", "HEAD^{tree}");
    const { adapter, runs } = agent(addCompost);
    const result = await revise(adapter, "Add a topic on compost.");
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(runs).toEqual([
      { kind: "outline", topics: [], note: "Add a topic on compost." },
      { kind: "web", topics: ["compost"], note: "Add a topic on compost." },
    ]);
    expect(await urls("compost")).toEqual(goodPages("compost"));
    expect(await urls("soil")).toEqual(["https://www.example.org/soil"]);
    expect(await subjects()).toHaveLength(2);

    expect(JSON.stringify(starts())).not.toContain("Add a topic on compost.");
    const [parent, ...children] = starts();
    expect(parent).toMatchObject({ op: "revise" });
    expect(children.map((event) => [event?.op, event?.parent])).toEqual([
      ["revise", parent?.jobId],
      ["research", parent?.jobId],
    ]);

    expect(result.out).toContain("may appear in web searches");
    expect(result.out).toContain("Chapter roots: saved");
    expect(result.out).toContain("Next: `rig approve");
    const undo = [...result.out.matchAll(/ {2}rig revert (\S+) {3}\((.*)\)/g)];
    expect(undo.map((match) => match[2])).toEqual(["the sources", "the change to the plan"]);
    for (const [, jobId] of undo) {
      const at = { env: repo.env as Record<string, string>, homedir: home };
      expect((await rig(["revert", jobId as string], at)).code).toBe(0);
    }
    expect(await repo.git("rev-parse", "HEAD^{tree}")).toBe(before);
  });

  it("replaces the pages of a topic the note asks about, once good ones are found", async () => {
    await start();
    const { adapter, runs } = agent((ws) => ask(ws, ["water", "leaves"]), {
      chapter: (ws) => (topicsIn(ws)[0]?.id === "leaves" ? nothingFound(ws) : undefined),
    });
    const result = await revise(adapter, "Better pages for water and leaves.");
    expect(runs.filter(({ kind }) => kind === "web").map(({ topics }) => topics)).toContainEqual([
      "water",
    ]);
    expect(await urls("water")).toEqual(goodPages("water"));
    expect(await urls("leaves")).toEqual(["https://www.example.org/leaves"]);
    // The outline is saved; the chapter without a new page can be done again.
    expect(result.code).toBe(1);
    expect(result.err).toContain("The changed plan is saved, but its sources are not complete.");
    expect(result.err).toContain("These chapters have no new sources: Chapter stems.");
    expect(result.err).toContain(`run rig research ${repo.rigDir} --track stems`);
  });

  it("researches nothing for a new name, and keeps the topic's sources", async () => {
    await start();
    const { adapter, runs } = agent((ws) => {
      outline(ws, (nodes) => {
        for (const node of nodes) {
          if (node.id === "water") node.id = "rain";
          if (Array.isArray(node.requires)) {
            node.requires = node.requires.map((id) => (id === "water" ? "rain" : id));
          }
        }
      });
      ws.write("renames.json", '[{ "from": "water", "to": "rain" }]');
    });
    const result = await revise(adapter, "Call water rain.");
    expect(result.code).toBe(0);
    expect(runs.map(({ kind }) => kind)).toEqual(["outline"]);
    expect(await urls("rain")).toEqual(["https://www.example.org/water"]);
    expect(result.out).not.toContain("To undo this");
  });

  it("a failed search keeps the outline and names the command that goes on", async () => {
    await start();
    const { adapter } = agent(addCompost, { chapter: nothingFound });
    const result = await revise(adapter, "Add a topic on compost.");
    expect(result.code).toBe(1);
    expect((await course()).curriculum?.tracks[0]?.nodes[1]?.id).toBe("compost");
    expect(result.err).toContain(`To try again, run rig research ${repo.rigDir}\n`);
    expect(result.out).toContain("Proposed topic list (proposed):");
  });

  it("changes a private draft without sending the outline to the web", async () => {
    await start(true);
    const { adapter } = agent(addCompost);
    const result = await revise(adapter, "Add a topic on compost.");
    expect(result.code).toBe(0);
    expect(result.out).toContain("rig research");
    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0]?.profile.web).toMatchObject({
      open: false,
      search: false,
      fetchDomains: [],
    });
    expect(await urls("compost")).toEqual([]);
  });

  it("consumes an app note once and keeps it out of the task log", async () => {
    await start();
    const { adapter, runs } = agent(addCompost);
    const dir = join(home, "learn-rig", "creating", "01ARZ3NDEKTSV4RRFFQ69G5FAV");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "answers.json");
    const note = '-"quoted words" & 100%';
    writeFileSync(file, JSON.stringify({ note }));
    const result = await rig(
      [
        "revise",
        repo.rigDir,
        "--no-research",
        "--note-file",
        file,
        "--job-id=01ARZ3NDEKTSV4RRFFQ69G5FAV",
      ],
      {
        env: { ...repo.env, LEARN_RIG_SHELL_JOB: "1" } as Record<string, string>,
        homedir: home,
        services: { adapter, openWeb: web.env },
      },
    );
    expect(result.code).toBe(0);
    expect(existsSync(file)).toBe(false);
    expect(runs[0]?.note).toBe(note);
    expect(starts()[0]?.args).not.toHaveProperty("note");
    expect(
      readFileSync(join(home, "learn-rig", "jobs", "01ARZ3NDEKTSV4RRFFQ69G5FAV.jsonl"), "utf8"),
    ).not.toContain("quoted words");
  });

  it("--no-research is one job that searches nothing", async () => {
    await start();
    const { adapter, runs } = agent(addCompost);
    const result = await revise(adapter, "Add a topic on compost.", "--no-research");
    expect(result.code).toBe(0);
    expect(runs).toHaveLength(1);
    expect(starts().map((event) => event?.parent)).toEqual([undefined]);
    expect(result.out).not.toContain("web searches");
    expect(result.out).toContain("1 new topic has no sources yet.");
  });

  it("a failed outline changes nothing and starts no search", async () => {
    await start();
    const { adapter, runs } = agent((ws) => ask(ws, ["nowhere"]));
    const result = await revise(adapter, "Something else.");
    expect(result.code).toBe(1);
    expect(runs.every(({ kind }) => kind === "outline")).toBe(true);
    expect(await subjects()).toEqual([]);
    expect(result.err).toContain("left the rig unchanged");
  });

  it("--json prints the parent, its jobs and the plan; --dry-run runs nothing", async () => {
    await start();
    const { adapter, runs } = agent(addCompost);
    const dry = await revise(adapter, "Add a topic on compost.", "--dry-run");
    expect(dry.code).toBe(0);
    expect(dry.out).toContain("find sources on the web for these topics, up to $3.00");
    expect(runs).toEqual([]);
    const result = JSON.parse((await revise(adapter, "Add compost.", "--json")).out);
    expect(result).toMatchObject({ op: "revise", status: "succeeded", exitCode: 0 });
    expect(result.jobs.map(({ op }: { op: string }) => op)).toEqual(["revise", "research"]);
    expect(result.plan.chapters[0].topics[1].id).toBe("compost");
  });
});
