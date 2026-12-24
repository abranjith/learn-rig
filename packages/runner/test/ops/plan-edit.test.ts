// @module-tag git
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  loadRig,
  type PlanEdit,
  planEditArgsSchema,
  type Rig,
  validateRig,
} from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CourseOptions } from "../../../contract/test/helpers/course.js";
import { webRecord } from "../../../contract/test/helpers/course.js";
import { agreedNames } from "../../src/designer/open-web.js";
import { jobLogPath } from "../../src/job/log.js";
import { type PlanEditReport, planEditOp, setContractRange } from "../../src/ops/plan-edit.js";
import { researchOp } from "../../src/ops/research.js";
import { revertOp } from "../../src/ops/revert.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { SKILLS_DIR } from "../../src/skills/load.js";
import { makeCourseRepo, pageWeb } from "../helpers/course-repo.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, snapshot, testEnv } from "../helpers/test-ops.js";
import { fakeWeb, researchAgent } from "../helpers/web.js";

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  temp = await makeTempRig("swimming-mini");
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

const args = (range = "^1.3.0") => ({ edits: [{ type: "contract-range", range }] });
const edit = (range?: string) =>
  runJob(planEditOp, temp.rigDir, args(range), {}, testEnv(temp, dirs));
const manifest = () => readFileSync(join(temp.rigDir, "rig.yaml"), "utf8");

describe("plan-edit", { timeout: 60_000 }, () => {
  it("raises the range in one commit and keeps every other byte", async () => {
    const path = join(temp.rigDir, "rig.yaml");
    writeFileSync(
      path,
      manifest().replace("contract: ^1.0.0", 'contract:   "^1.0.0"   # keep this note'),
    );
    await temp.git("commit", "-qam", "comment");
    const before = manifest();
    const result = await edit();
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(manifest()).toBe(before.replace('"^1.0.0"', "^1.3.0"));
    expect(manifest()).toContain("^1.3.0   # keep this note");
    expect(await temp.git("log", "-1", "--format=%s")).toContain(
      "rig plan-edit: raise the contract range to ^1.3.0",
    );
  });

  it("makes no commit when the range is already enough, and never lowers it", async () => {
    await edit();
    const head = await temp.git("rev-parse", "HEAD");
    for (const range of ["^1.3.0", "^1.1.0"]) {
      expect(await edit(range)).toMatchObject({ status: "succeeded", commits: 0 });
    }
    expect(await temp.git("rev-parse", "HEAD")).toBe(head);
  });

  it("refuses a range this learn-rig can't read, and edits it doesn't know", async () => {
    await expect(edit("^9.0.0")).rejects.toThrow(/doesn't include Rig Contract/);
    expect(planEditArgsSchema.safeParse({ edits: [{ type: "title", value: "x" }] }).success).toBe(
      false,
    );
    expect(planEditArgsSchema.safeParse({ edits: [] }).success).toBe(false);
  });

  it("a dry run names both ranges", async () => {
    const result = await dryRunJob(planEditOp, temp.rigDir, args(), {}, testEnv(temp, dirs));
    expect(result.notes).toEqual(["would raise the contract range from ^1.0.0 to ^1.3.0"]);
  });

  it("quotes a range YAML would read as something else", () => {
    expect(setContractRange("contract: ^1.0.0\nid: a\n", ">=1.3.0")).toBe(
      'contract: ">=1.3.0"\nid: a\n',
    );
    expect(() => setContractRange("id: a\n", "^1.3.0")).toThrow(/no `contract`/);
  });

  it("is undone last: planned sources need the range", async () => {
    const original = await snapshot(temp.rigDir);
    const raised = await edit();
    const beforeResearch = await snapshot(temp.rigDir);
    const web = fakeWeb();
    const researched = await runJob(
      researchOp,
      temp.rigDir,
      await agreedNames((await loadRig(await createFsReader(temp.rigDir))).rig as Rig, {
        for: "sources",
      }),
      {},
      testEnv(temp, dirs, { adapter: researchAgent(web), skillsDir: SKILLS_DIR, ...web.env }),
    );
    expect(researched.status).toBe("succeeded");
    const revert = (job: string) => runJob(revertOp, temp.rigDir, { job }, {}, testEnv(temp, dirs));
    const refused = await revert(raised.jobId);
    expect(refused).toMatchObject({ status: "failed", commits: 0 });
    expect(refused.tasks[0]?.error?.message).toContain("manifest.contract.feature");
    expect(await revert(researched.jobId)).toMatchObject({ status: "succeeded" });
    expect(await snapshot(temp.rigDir)).toEqual(beforeResearch);
    expect(await revert(raised.jobId)).toMatchObject({ status: "succeeded" });
    expect(await snapshot(temp.rigDir)).toEqual(original);
  });
});

describe("plan-edit on a course's plan", { timeout: 60_000 }, () => {
  let course: TempRig;
  afterEach(() => course?.cleanup());

  async function start(options: CourseOptions = {}, extra: Record<string, string> = {}) {
    course = await makeCourseRepo(options, extra);
    return course;
  }
  const run = (edits: readonly PlanEdit[], web = pageWeb({})) =>
    runJob(
      planEditOp,
      course.rigDir,
      { edits },
      {},
      testEnv(course, dirs, { openPage: web.openPage }),
    );
  const undo = (job: string) => runJob(revertOp, course.rigDir, { job }, {}, testEnv(course, dirs));
  const commits = async () => Number(await course.git("rev-list", "--count", "HEAD"));
  const codes = (result: { planReport?: unknown }) =>
    (result.planReport as PlanEditReport).notes.map(({ code }) => code);
  const log = (jobId: string) =>
    readFileSync(jobLogPath(dirs.jobsDir, jobId), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  async function errors() {
    const { rig, diagnostics } = await loadRig(await createFsReader(course.rigDir));
    return [...diagnostics, ...(rig === undefined ? [] : validateRig(rig))]
      .filter(({ severity, code }) => severity === "error" || code === "node.folder.orphan")
      .map(({ code }) => code);
  }

  it("removes a topic in one commit, leaves no folder, and the undo restores every file", async () => {
    await start(
      { planned: { water: ["https://example.org/w"] } },
      { "nodes/water/deep/note.txt": "mine" },
    );
    const before = await snapshot(course.rigDir);
    const result = await run([
      { type: "remove-topic", topic: "water" },
      { type: "order-chapters", chapters: ["stems", "roots", "fruit"] },
    ]);
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(codes(result)).toEqual(["plan.topic.removed", "plan.requires", "plan.chapters.ordered"]);
    expect(existsSync(join(course.rigDir, "nodes"))).toBe(false);
    expect(await errors()).toEqual([]);
    expect(await course.git("status", "--porcelain")).toBe("");
    expect(await course.git("log", "-1", "--format=%s")).toContain(
      'Removed the topic "Topic water"',
    );
    expect(await undo(result.jobId)).toMatchObject({ status: "succeeded" });
    expect(await snapshot(course.rigDir)).toEqual(before);
  });

  it("a list with one bad edit changes nothing, and every problem is named", async () => {
    await start();
    const attempt = run([
      { type: "remove-topic", topic: "water" },
      { type: "remove-topic", topic: "nope" },
      { type: "remove-chapter", chapter: "never" },
    ]);
    await expect(attempt).rejects.toMatchObject({
      exitCode: 2,
      problems: [expect.stringContaining('"nope"'), expect.stringContaining('"never"')],
    });
    expect(await commits()).toBe(2);
  });

  it("raises an older range once, and an edit that changes nothing makes no commit", async () => {
    await start({ contract: "^1.0.0" });
    await run([{ type: "block-site", site: "example.org" }]);
    const text = readFileSync(join(course.rigDir, "rig.yaml"), "utf8");
    expect(text).toContain("^1.3.0");
    await run([{ type: "block-site", site: "example.com" }]);
    expect(readFileSync(join(course.rigDir, "rig.yaml"), "utf8")).toBe(text);
    const count = await commits();
    const again = await run([{ type: "block-site", site: "example.com" }]);
    expect(again).toMatchObject({ status: "succeeded", commits: 0 });
    expect(codes(again)).toEqual(["plan.unchanged"]);
    expect(await commits()).toBe(count);
  });

  it("the job log names the op, its version and the edits", async () => {
    await start();
    const edits: PlanEdit[] = [{ type: "drop-depth", chapter: "roots", level: "L1" }];
    const before = await snapshot(course.rigDir);
    const result = await run(edits);
    expect(log(result.jobId)[0]).toMatchObject({
      op: "plan-edit",
      opVersion: planEditOp.version,
      args: { edits },
    });
    expect(await errors()).toEqual([]);
    await undo(result.jobId);
    expect(await snapshot(course.rigDir)).toEqual(before);
  });

  it("blocks a site on an approved course; the undo brings pages, records and sites back", async () => {
    await start({
      status: "approved",
      domains: ["example.org", "lab.example.org"],
      planned: { water: ["https://lab.example.org/w"] },
      files: {
        "nodes/soil/sources.yaml": JSON.stringify({
          records: [webRecord("s1", "https://lab.example.org/a")],
        }),
      },
    });
    const before = await snapshot(course.rigDir);
    const result = await run([{ type: "block-site", site: "lab.example.org" }]);
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(codes(result)).toEqual([
      "plan.site.blocked",
      "plan.pages.removed",
      "plan.records.removed",
      "plan.site.parent-allowed",
      "plan.topic.no-source",
    ]);
    expect(await errors()).toEqual([]);
    await undo(result.jobId);
    expect(await snapshot(course.rigDir)).toEqual(before);
  });

  it("does not block a site that lessons cite, and lists them", async () => {
    const fixture = await makeTempRig("aws-mini");
    course = fixture;
    const { rig } = await loadRig(await createFsReader(fixture.rigDir));
    const cited = [...(rig?.content.values() ?? [])]
      .flatMap(({ sources }) => sources)
      .flatMap(({ via }) => (via.type === "web" ? [new URL(via.url).hostname] : []))[0];
    const attempt = run([{ type: "block-site", site: cited ?? "" }]);
    await expect(attempt).rejects.toMatchObject({
      exitCode: 2,
      problems: [expect.stringContaining("because these lessons cite it")],
    });
    expect(await commits()).toBe(1);
  });

  it("adds a page with the title it read, and logs it without its text", async () => {
    await start({ contract: "^1.1.0" });
    const web = pageWeb({ "https://example.org/a?x=1": {} });
    const result = await run(
      [{ type: "add-page", topic: "soil", url: "https://example.org/a?x=1#top" }],
      web,
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect((result.planReport as PlanEditReport).notes[0]?.message).toBe(
      'Added "A page" (example.org) to "Topic soil".',
    );
    const { rig } = await loadRig(await createFsReader(course.rigDir));
    expect(rig?.content.get("soil")?.planned).toEqual([
      expect.objectContaining({ title: "A page", why: "Added by the learner" }),
    ]);
    const events = log(result.jobId);
    expect(events.filter(({ type }) => type === "page_checked")).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain("A sentence");
    expect(await errors()).toEqual([]);
  });

  it("two bad pages are both named, and a good one beside them isn't saved", async () => {
    await start();
    const web = pageWeb({
      "https://example.org/good": {},
      "https://example.org/file": { type: "application/pdf" },
    });
    const result = await run(
      ["good", "file", "gone"].map((path) => ({
        type: "add-page" as const,
        topic: "soil",
        url: `https://example.org/${path}`,
      })),
      web,
    );
    expect(result).toMatchObject({
      status: "failed",
      exitCode: 1,
      commits: 0,
      planReport: {
        notes: [],
        problems: [
          { index: 1, code: "plan.page.unreadable" },
          { index: 2, code: "plan.page.unreadable" },
        ],
      },
    });
    const gate = log(result.jobId).find(({ type }) => type === "gate_result");
    expect(gate.diagnostics.map(({ field }: { field: string }) => field)).toEqual([
      "edits[1]",
      "edits[2]",
    ]);
    expect(await commits()).toBe(2);
    expect(await course.git("status", "--porcelain")).toBe("");
  });

  it("opens a page on a site that an earlier edit allows, and refuses a redirect to a blocked one", async () => {
    await start({ avoid: ["example.org", "example.com"] });
    const web = pageWeb({
      "https://example.org/a": {},
      "https://example.org/b": { to: "https://example.com/b" },
    });
    const allow: PlanEdit = { type: "allow-site", site: "example.org" };
    const add = (path: string): PlanEdit => ({
      type: "add-page",
      topic: "soil",
      url: `https://example.org/${path}`,
    });
    expect(await run([allow, add("b")], web)).toMatchObject({ exitCode: 1, commits: 0 });
    expect(web.asked).toEqual(["https://example.org/b"]);
    expect(await run([allow, add("a")], web)).toMatchObject({ exitCode: 0, commits: 1 });
  });

  it("refuses a page that ends at one already planned", async () => {
    await start({ planned: { soil: ["https://example.org/a"] } });
    const web = pageWeb({
      "https://example.org/old": { to: "https://example.org/a" },
      "https://example.org/a": {},
    });
    const url = "https://example.org/old";
    expect(await run([{ type: "add-page", topic: "soil", url }], web)).toMatchObject({
      exitCode: 1,
      planReport: { problems: [{ code: "plan.page.duplicate" }] },
    });
  });

  it("a dry run opens nothing and changes nothing", async () => {
    await start();
    const web = pageWeb({});
    const edits: PlanEdit[] = [
      { type: "remove-topic", topic: "water" },
      { type: "add-page", topic: "soil", url: "https://example.org/a" },
    ];
    const env = testEnv(course, dirs, { openPage: web.openPage });
    const result = await dryRunJob(planEditOp, course.rigDir, { edits }, {}, env);
    expect(result.exitCode).toBe(0);
    expect(result.notes).toContain('Add https://example.org/a to "Topic soil".');
    expect(result.notes.at(-1)).toContain("doesn't open pages");
    expect(web.asked).toEqual([]);
    expect(await commits()).toBe(2);
  });
});
