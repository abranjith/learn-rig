// @module-tag git
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { curriculumSchema, loadRig, type Rig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { CourseOptions } from "../../../contract/test/helpers/course.js";
import { plannedPage, webRecord } from "../../../contract/test/helpers/course.js";
import { agreedNames } from "../../src/designer/open-web.js";
import {
  type ApproveReport,
  approveOp,
  approveStatus,
  planApproval,
} from "../../src/ops/approve.js";
import { planEditOp } from "../../src/ops/plan-edit.js";
import { getOp } from "../../src/ops/registry.js";
import { researchOp } from "../../src/ops/research.js";
import { revertOp } from "../../src/ops/revert.js";
import { reviewOp } from "../../src/ops/review.js";
import type { PipelineError } from "../../src/pipeline/context.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { SKILLS_DIR } from "../../src/skills/load.js";
import { makeCourseRepo, pageWeb } from "../helpers/course-repo.js";
import { makeTempRig, type PaperRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, snapshot, testEnv } from "../helpers/test-ops.js";
import { fakeWeb, researchAgent } from "../helpers/web.js";

let temp: TempRig | undefined;
let dirs: JobDirs;
beforeEach(async () => {
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp?.cleanup();
  temp = undefined;
  await dirs.cleanup();
});

async function rigWith(name: PaperRig, edit: (curriculum: string) => string): Promise<TempRig> {
  const made = await makeTempRig(name);
  temp = made;
  const path = join(made.rigDir, "curriculum.yaml");
  writeFileSync(path, edit(readFileSync(path, "utf8")));
  await made.git("commit", "-qam", "prepare");
  return made;
}

/** The page of `aws-mini` on a site that still waits. */
const MINI_WEB = pageWeb({ "https://www.example.org/notes/subnets": {} });

const PENDING = [
  "pendingChangeSet:",
  "  note: Make the network track clearer",
  "  changes:",
  "    - type: add",
  "      track: networking",
  "      after: subnets-and-routing",
  "      node: { id: peering, title: Network peering, summary: Linking two private networks., requires: [vpc-basics] }",
  "    - type: rename",
  "      id: vpc-basics",
  "      newId: vpc-fundamentals",
  "    - type: retire",
  "      id: instance-basics",
  "    - type: reorder",
  "      track: networking",
  "      order: [networking-overview, vpc-fundamentals, peering, subnets-and-routing, networking-boss]",
  "",
].join("\n");

const loadAt = async (dir: string): Promise<Rig> => {
  const loaded = await loadRig(await createFsReader(dir));
  if (loaded.rig === undefined) throw new Error("rig did not load");
  return loaded.rig;
};
const approve = (t: TempRig, extra: Partial<Parameters<typeof testEnv>[2]> = {}) =>
  runJob(approveOp, t.rigDir, {}, {}, testEnv(t, dirs, { openPage: MINI_WEB.openPage, ...extra }));
const proposed = (text: string) => text.replace("status: approved", "status: proposed");

describe("rig approve", { timeout: 60_000 }, () => {
  it("is registered as a deterministic op that does not need approval", () => {
    expect(getOp("approve")).toBe(approveOp);
    expect(approveOp).toMatchObject({
      mode: "deterministic",
      version: "1.2.0",
      requiresApproved: false,
      exactWrites: true,
    });
  });

  it("approves a proposed curriculum: one commit, one line changed, content ops allowed", async () => {
    const t = await rigWith("swimming-mini", proposed);
    const before = await snapshot(t.rigDir);
    const blocked = await runJob(reviewOp, t.rigDir, { bridges: true }, {}, testEnv(t, dirs)).catch(
      (cause: unknown) => cause,
    );
    expect((blocked as PipelineError).exitCode).toBe(3);

    const result = await approve(t);
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 1 });
    expect(result.tasks[0]?.scope).toBe("curriculum");
    const message = await t.git("log", "-1", "--format=%B");
    expect(message).toContain("rig approve: curriculum");
    expect(message).toContain("Rig-Op: approve");
    expect(message).toContain("Rig-Scope: curriculum");
    const diff = await t.git("diff", "--numstat", "HEAD~1", "HEAD");
    expect(diff).toBe("1\t1\tcurriculum.yaml");
    const after = await snapshot(t.rigDir);
    expect(after["curriculum.yaml"]).toBe(
      before["curriculum.yaml"]?.replace("status: proposed", "status: approved"),
    );

    const review = await runJob(reviewOp, t.rigDir, { bridges: true }, {}, testEnv(t, dirs));
    expect(review.exitCode).toBe(0);
  });

  it("applies a pending change set in one commit and moves renamed folders byte for byte", async () => {
    const t = await rigWith("aws-mini", (text) => `${text}${PENDING}`);
    const before = await loadAt(t.rigDir);
    const bytesBefore = await snapshot(join(t.rigDir, "nodes", "vpc-basics"));

    const result = await approve(t);
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 1 });
    expect(result.tasks[0]?.scope).toBe("change-set");
    expect(await t.git("log", "-1", "--format=%s")).toBe(
      "rig approve: change set (4 changes) and 1 site",
    );

    expect(existsSync(join(t.rigDir, "nodes", "vpc-basics"))).toBe(false);
    expect(await t.git("ls-tree", "-r", "--name-only", "HEAD", "--", "nodes/vpc-basics")).toBe("");
    expect(await snapshot(join(t.rigDir, "nodes", "vpc-fundamentals"))).toEqual(bytesBefore);

    const after = await loadAt(t.rigDir);
    // `contentHash` is `hashLayerBody` of each layer: learner flags are tied to it.
    const hashes = (rig: Rig, folder: string) =>
      (rig.content.get(folder)?.layers ?? []).map((layer) => layer.contentHash);
    expect(hashes(after, "vpc-fundamentals")).toEqual(hashes(before, "vpc-basics"));
    expect(hashes(after, "vpc-fundamentals").length).toBeGreaterThan(0);

    const curriculum = curriculumSchema.parse(
      parse(readFileSync(join(t.rigDir, "curriculum.yaml"), "utf8")),
    );
    expect(curriculum.pendingChangeSet).toBeUndefined();
    const networking = curriculum.tracks[0];
    expect(networking?.nodes.map((node) => node.id)).toEqual([
      "networking-overview",
      "vpc-fundamentals",
      "peering",
      "subnets-and-routing",
      "networking-boss",
      "nat-gateways",
    ]);
    expect(networking?.nodes[1]?.formerly).toEqual(["vpc-intro", "vpc-basics"]);
    expect(curriculum.tracks[1]?.nodes[1]).toMatchObject({ id: "instance-basics", retired: true });
    expect(await t.git("status", "--porcelain")).toBe("");
  });

  it("an approved rig with no pending set exits 0 without a commit", async () => {
    const made = await makeTempRig("swimming-mini");
    temp = made;
    const head = await made.git("rev-parse", "HEAD");
    const result = await approve(made);
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 0 });
    expect(result.tasks[0]?.status).toBe("skipped");
    expect(await made.git("rev-parse", "HEAD")).toBe(head);
  });

  it("a hand-edited pending set that the gates reject stops at preflight with exit 2", async () => {
    const t = await rigWith(
      "aws-mini",
      (text) =>
        `${text}pendingChangeSet:\n  note: x\n  changes:\n    - type: retire\n      id: ghost\n`,
    );
    const head = await t.git("rev-parse", "HEAD");
    const error = await approve(t).catch((cause: unknown) => cause);
    expect((error as PipelineError).exitCode).toBe(2);
    expect((error as PipelineError).message).toContain("changeSet.ref.unknown");
    expect(await t.git("rev-parse", "HEAD")).toBe(head);
  });

  it("a pending set that passes the gates but cannot apply fails with exit 1 and the problems", async () => {
    const t = await rigWith(
      "aws-mini",
      (text) =>
        `${text}pendingChangeSet:\n  note: x\n  changes:\n    - type: rename\n      id: vpc-basics\n      newId: nat-gateways\n`,
    );
    const head = await t.git("rev-parse", "HEAD");
    const result = await approve(t);
    expect(result.exitCode).toBe(1);
    expect(result.tasks[0]?.error?.message).toContain("changeSet.rename.taken");
    expect(await t.git("rev-parse", "HEAD")).toBe(head);
    expect(await t.git("status", "--porcelain")).toBe("");
  });

  it("a renamed folder holding a file that is not UTF-8 text stops with exit 3", async () => {
    const t = await rigWith("aws-mini", (text) => `${text}${PENDING}`);
    writeFileSync(
      join(t.rigDir, "nodes", "vpc-basics", "diagram.bin"),
      Buffer.from([0xff, 0xfe, 0x00, 0x81]),
    );
    await t.git("add", "-A");
    await t.git("commit", "-qm", "binary");
    const error = await approve(t).catch((cause: unknown) => cause);
    expect((error as PipelineError).exitCode).toBe(3);
    expect((error as PipelineError).message).toContain("nodes/vpc-basics/diagram.bin");
  });

  it("--dry-run writes nothing and lists the changes and the moves", async () => {
    const t = await rigWith("aws-mini", (text) => `${text}${PENDING}`);
    const before = await snapshot(t.rigDir);
    const result = await dryRunJob(approveOp, t.rigDir, {}, {}, testEnv(t, dirs));
    expect(result.exitCode).toBe(0);
    expect(result.notes).toEqual([
      "1 planned page must open before approval.",
      "would apply the pending change set:",
      '  + add "Network peering" (peering) to networking after subnets-and-routing',
      "  ~ rename vpc-basics → vpc-fundamentals",
      "  - retire instance-basics",
      "  ⇅ reorder networking: networking-overview, vpc-fundamentals, peering, subnets-and-routing, networking-boss",
      "would move nodes/vpc-basics/ to nodes/vpc-fundamentals/",
      "would allow these sites, each with the sites below it:",
      "  www.example.org",
      "a dry run opens no pages, so approval may still stop at one",
    ]);
    expect(await snapshot(t.rigDir)).toEqual(before);
  });

  it.each([
    ["swimming-mini", proposed],
    ["aws-mini", (text: string) => `${text}${PENDING}`],
  ] as const)("rig revert restores the exact pre-approval state of %s", async (name, edit) => {
    const t = await rigWith(name, edit);
    const before = await snapshot(t.rigDir);
    const result = await approve(t);
    expect(result.commits).toBe(1);
    const reverted = await runJob(revertOp, t.rigDir, { job: result.jobId }, {}, testEnv(t, dirs));
    expect(reverted.exitCode).toBe(0);
    expect(await snapshot(t.rigDir)).toEqual(before);
  });
});

describe("approveStatus and planApproval", () => {
  it("changes only the status value", () => {
    const text = "# list\nstatus: proposed # not yet\ntracks: []\n";
    expect(approveStatus(text)).toBe("# list\nstatus: approved # not yet\ntracks: []\n");
  });

  it("refuses a file without a plain status", () => {
    expect(() => approveStatus("tracks: []\n")).toThrow(/status/);
  });

  it("plans nothing without a rig", () => {
    expect(planApproval(undefined, { curriculum: "status: proposed\n" })).toEqual({
      kind: "nothing",
    });
  });
});

/** The lesson topics of the small course. */
const TOPICS = [
  "roots-overview",
  "soil",
  "water",
  "seeds",
  "stems-overview",
  "shoots",
  "leaves",
  "fruit-overview",
  "harvest",
];
const url = (host: string, path: string) => `https://${host}/${path}`;
/** Every topic has a page on `www.example.org`, and `more` adds to it. */
const everywhere = (more: Record<string, string[]> = {}) =>
  Object.fromEntries(TOPICS.map((id) => [id, [url("www.example.org", id), ...(more[id] ?? [])]]));
const answers = (planned: Record<string, readonly string[]>) =>
  Object.fromEntries(
    Object.values(planned)
      .flat()
      .map((address) => [address, {}]),
  );
const domains = (rig: Rig) => rig.manifest.sourcePolicy.web.domains;

describe("approving a researched plan", { timeout: 60_000 }, () => {
  const start = async (options: CourseOptions, extra: Record<string, string> = {}) => {
    temp = await makeCourseRepo(options, extra);
    return temp;
  };
  const undo = (t: TempRig, job: string) =>
    runJob(revertOp, t.rigDir, { job }, {}, testEnv(t, dirs));

  it("opens each page once, then allows every site in use in one commit; undo restores all", async () => {
    const planned = everywhere({
      soil: [url("example.org", "a"), url("lab.example.org", "a")],
      water: [url("lab.example.org", "a")],
    });
    const t = await start({
      domains: ["zoo.example.com", "example.org"],
      planned,
      avoid: ["ads.example.org"],
    });
    const before = await snapshot(t.rigDir);
    const web = pageWeb(answers(planned));
    const lines: string[] = [];
    const result = await approve(t, {
      openPage: web.openPage,
      onPlan: (more) => lines.push(...more),
    });
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(lines).toEqual(["11 planned pages must open before approval."]);
    expect(web.asked).toHaveLength(11);
    expect(new Set(web.asked).size).toBe(11);
    const rig = await loadAt(t.rigDir);
    expect(rig.curriculum?.status).toBe("approved");
    expect(domains(rig)).toEqual([
      "zoo.example.com",
      "example.org",
      "lab.example.org",
      "www.example.org",
    ]);
    expect((result.planReport as ApproveReport).addedSites).toEqual([
      "lab.example.org",
      "www.example.org",
    ]);
    await undo(t, result.jobId);
    expect(await snapshot(t.rigDir)).toEqual(before);
  });

  it("refuses topics without a source, by chapter; challenges and private sources are fine", async () => {
    const { soil: _soil, harvest: _harvest, water: _water, ...planned } = everywhere();
    const local = {
      ...plannedPage("", "note"),
      via: { type: "local", source: "coaching-notes", path: "water.md" },
      mediaType: "text/markdown",
    };
    const t = await start(
      { planned },
      { "nodes/water/sources.yaml": JSON.stringify({ records: [], planned: [local] }) },
    );
    const manifest = JSON.parse(readFileSync(join(t.rigDir, "rig.yaml"), "utf8"));
    manifest.sourcePolicy.local = ["coaching-notes"];
    writeFileSync(join(t.rigDir, "rig.yaml"), JSON.stringify(manifest));
    await t.git("commit", "-qam", "notes");
    const web = pageWeb({});
    const error = (await approve(t, { openPage: web.openPage }).catch(
      (cause) => cause,
    )) as PipelineError;
    expect(error.exitCode).toBe(3);
    expect(error.message).toContain('  Chapter roots: "Topic soil" (soil)\n');
    expect(error.message).toContain('  Chapter fruit: "Topic harvest" (harvest)\n');
    expect(error.message).not.toContain("water");
    expect(error.message).not.toContain("boss");
    expect(error.message).toContain("rig plan edit garden --add-page");
    expect(web.asked).toEqual([]);
  });

  it("names every page that fails, writes nothing, and works when tried again", async () => {
    const planned = everywhere({
      soil: [url("example.org", "gone")],
      water: [url("example.org", "gone")],
    });
    const t = await start({ planned });
    const good = answers(planned);
    const moved = url("www.example.org", "leaves");
    const web = pageWeb({
      ...good,
      [url("example.org", "gone")]: { status: 404 },
      [moved]: { to: url("elsewhere.example.net", "leaves") },
    });
    const result = await approve(t, { openPage: web.openPage });
    expect(result).toMatchObject({ exitCode: 1, commits: 0 });
    const { unreadable } = result.planReport as ApproveReport;
    expect(unreadable?.map(({ url: address, topics }) => [address, topics]).sort()).toEqual([
      [url("example.org", "gone"), ["soil", "water"]],
      [moved, ["leaves"]],
    ]);
    expect(await t.git("status", "--porcelain")).toBe("");
    expect((await loadAt(t.rigDir)).curriculum?.status).toBe("proposed");
    const again = await approve(t, { openPage: pageWeb(good).openPage });
    expect(again).toMatchObject({ exitCode: 0, commits: 1 });
  });

  it("a course without research keeps its rig.yaml, also with a blocked site", async () => {
    const t = await start({ avoid: ["example.org"], domains: ["example.com"] });
    const before = readFileSync(join(t.rigDir, "rig.yaml"), "utf8");
    expect(await approve(t)).toMatchObject({ exitCode: 0, commits: 1 });
    expect(readFileSync(join(t.rigDir, "rig.yaml"), "utf8")).toBe(before);
  });

  it("a dry run lists the sites and opens nothing", async () => {
    const t = await start({ planned: everywhere() });
    const web = pageWeb({});
    const env = testEnv(t, dirs, { openPage: web.openPage });
    const { notes, exitCode } = await dryRunJob(approveOp, t.rigDir, {}, {}, env);
    expect(exitCode).toBe(0);
    expect(notes).toEqual([
      "9 planned pages must open before approval.",
      "would approve the proposed curriculum (status: approved)",
      "would allow these sites, each with the sites below it:",
      "  www.example.org",
      "a dry run opens no pages, so approval may still stop at one",
    ]);
    expect(web.asked).toEqual([]);
  });
});

describe("approving waiting sites", { timeout: 60_000 }, () => {
  const wait = url("new.example.net", "a");
  const start = async (options: CourseOptions, extra: Record<string, string> = {}) => {
    temp = await makeCourseRepo({ status: "approved", ...options }, extra);
    return temp;
  };

  it("opens only the pages that wait, keeps sites that records use, and is then done", async () => {
    const planned = { soil: [wait, url("example.org", "a")] };
    const t = await start({
      domains: ["example.org", "old.example.com"],
      planned,
      files: {
        "nodes/water/sources.yaml": JSON.stringify({
          records: [webRecord("s1", url("old.example.com", "a"))],
        }),
      },
    });
    const web = pageWeb({ [wait]: {} });
    const result = await approve(t, { openPage: web.openPage });
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect(result.tasks[0]?.scope).toBe("sites");
    expect(web.asked).toEqual([wait]);
    expect(domains(await loadAt(t.rigDir))).toEqual([
      "example.org",
      "old.example.com",
      "new.example.net",
    ]);
    // Topics without a source don't block an approved course; they are named.
    expect((result.planReport as ApproveReport).withoutSource.join()).toContain('"Topic water"');
    expect(await approve(t, { openPage: web.openPage })).toMatchObject({ exitCode: 0, commits: 0 });
    await runJob(revertOp, t.rigDir, { job: result.jobId }, {}, testEnv(t, dirs));
    expect(domains(await loadAt(t.rigDir))).toEqual(["example.org", "old.example.com"]);
  });

  const change = (changes: object[]) => ({ pendingChangeSet: { note: "Better", changes } });
  async function withChanges(t: TempRig, changes: object[]) {
    const path = join(t.rigDir, "curriculum.yaml");
    const outline = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, JSON.stringify({ ...outline, ...change(changes) }));
    await t.git("commit", "-qam", "changes");
  }

  it("applies a change set and the sites together, or neither", async () => {
    const retired = url("retired.example.net", "a");
    const t = await start({ planned: { soil: [wait], harvest: [retired], water: [retired] } });
    await withChanges(t, [
      { type: "rename", id: "soil", newId: "earth" },
      { type: "requires", id: "seeds", requires: ["earth"] },
      { type: "retire", id: "water" },
      {
        type: "add",
        track: "fruit",
        node: { id: "store", title: "Store it", summary: "Keep it." },
      },
      { type: "retire", id: "harvest" },
    ]);
    const before = await snapshot(t.rigDir);
    const failed = await approve(t, { openPage: pageWeb({}).openPage });
    expect(failed).toMatchObject({ exitCode: 1, commits: 0 });
    expect((failed.planReport as ApproveReport).unreadable).toEqual([
      expect.objectContaining({ url: wait, topics: ["soil"] }),
    ]);
    expect(await snapshot(t.rigDir)).toEqual(before);

    const web = pageWeb({ [wait]: {} });
    const result = await approve(t, { openPage: web.openPage });
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect(web.asked).toEqual([wait]);
    const rig = await loadAt(t.rigDir);
    expect(domains(rig)).toEqual(["new.example.net"]);
    expect(rig.content.get("earth")?.planned).toHaveLength(1);
    expect(rig.curriculum?.pendingChangeSet).toBeUndefined();
    expect(await t.git("log", "-1", "--format=%s")).toBe(
      "rig approve: change set (5 changes) and 1 site",
    );
  });

  it("research, an edit and an approval on an old course raise the range once", async () => {
    temp = await makeTempRig("swimming-mini");
    const t = temp;
    const web = fakeWeb();
    const extra = { ...web.env, adapter: researchAgent(web), skillsDir: SKILLS_DIR };
    const lessons = async () =>
      Object.entries(await snapshot(t.rigDir)).filter(([path]) => path.endsWith(".md"));
    const before = await lessons();
    const edit = (edits: object[]) =>
      runJob(planEditOp, t.rigDir, { edits }, {}, testEnv(t, dirs, extra));
    await edit([{ type: "contract-range", range: "^1.3.0" }]);
    const found = await runJob(
      researchOp,
      t.rigDir,
      await agreedNames(await loadAt(t.rigDir), { for: "sources" }),
      {},
      testEnv(t, dirs, extra),
    );
    expect(found.exitCode).toBe(0);
    expect(domains(await loadAt(t.rigDir))).toEqual([]);
    await edit([{ type: "block-site", site: "two.example.com" }]);
    expect(await approve(t, extra)).toMatchObject({ exitCode: 0, commits: 1 });
    expect(domains(await loadAt(t.rigDir))).toEqual(["one.example.org"]);
    expect(await lessons()).toEqual(before);
    const log = await t.git("log", "-p", "--format=", "--", "rig.yaml");
    expect(log.match(/^\+contract: \^1\.3\.0/gm)).toHaveLength(1);
  });
});
