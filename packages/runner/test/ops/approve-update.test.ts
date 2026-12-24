// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRig, type Rig, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ApproveReport, approveOp } from "../../src/ops/approve.js";
import { planEditOp } from "../../src/ops/plan-edit.js";
import { revertOp } from "../../src/ops/revert.js";
import type { PipelineError } from "../../src/pipeline/context.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { makeCourseRepo, pageWeb } from "../helpers/course-repo.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, snapshot, testEnv } from "../helpers/test-ops.js";
import { commitUpdate, UPDATE } from "../helpers/update.js";

/** Approving a whole update (FEAT-030): the outline, parts, sources and sites in one commit. */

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

const SET_PAGES = [...UPDATE.matchAll(/url: (\S+)/g)].map(([, url]) => url as string);
/** `aws-mini` has a planned page on a site that waited before the update. */
const WAITING = "https://www.example.org/notes/subnets";
const ALL_PAGES = Object.fromEntries([...SET_PAGES, WAITING].map((url) => [url, {}]));

async function start(update: string = UPDATE, prepare?: (t: TempRig) => void): Promise<TempRig> {
  const made = await makeTempRig("aws-mini");
  temp = made;
  prepare?.(made);
  await commitUpdate(made, update);
  return made;
}
const edit = (t: TempRig, name: string, change: (text: string) => string) => {
  const path = join(t.rigDir, name);
  writeFileSync(path, change(readFileSync(path, "utf8")));
};
async function approve(t: TempRig, pages: Parameters<typeof pageWeb>[0] = ALL_PAGES) {
  const web = pageWeb(pages);
  const env = testEnv(t, dirs, { openPage: web.openPage });
  return { ...(await runJob(approveOp, t.rigDir, {}, {}, env)), asked: web.asked };
}
const refusal = (t: TempRig) =>
  approve(t).then(
    () => undefined,
    (cause: unknown) => cause as PipelineError,
  );
async function course(t: TempRig): Promise<Rig> {
  const loaded = await loadRig(await createFsReader(t.rigDir));
  if (loaded.rig === undefined) throw new Error("the course does not load");
  const problems = [...loaded.diagnostics, ...validateRig(loaded.rig)];
  expect(problems.filter(({ severity }) => severity === "error")).toEqual([]);
  return loaded.rig;
}
const changed = async (t: TempRig) =>
  (await t.git("diff", "--name-only", "--no-renames", "HEAD~1", "HEAD")).split("\n").sort();

describe("approving an update", { timeout: 60_000 }, () => {
  it("writes the outline, parts, sources, sites and notes in one commit, and undo restores all", async () => {
    const t = await start();
    const before = await snapshot(t.rigDir);
    const result = await approve(t);
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 1 });
    expect([...result.asked].sort()).toEqual([...SET_PAGES, WAITING].sort());
    expect(await changed(t)).toEqual([
      "curriculum.yaml",
      "nodes/identity-policies/sources.yaml",
      "nodes/instance-basics/sources.yaml",
      "nodes/security-overview/sources.yaml",
      "research.yaml",
      "rig.yaml",
    ]);
    // The sites of the update, and the one that waited already.
    expect((result.planReport as ApproveReport).addedSites).toEqual([
      "owasp.org",
      "www.example.org",
    ]);
    const rig = await course(t);
    expect(rig.curriculum?.pendingChangeSet).toBeUndefined();
    expect(rig.curriculum?.tracks.map(({ id }) => id)).toEqual([
      "networking",
      "security",
      "compute",
    ]);
    expect(rig.manifest.phases.map(({ id }) => id).slice(-2)).toEqual([
      "l1-compute-security",
      "scenarios-security",
    ]);
    // Sites that written lessons cite stay allowed.
    expect(rig.manifest.sourcePolicy.web.domains).toEqual(
      expect.arrayContaining(["docs.aws.amazon.com", "owasp.org", "www.example.org"]),
    );
    expect(rig.content.get("identity-policies")?.planned).toHaveLength(2);
    expect(rig.research?.leftOut.map(({ title }) => title)).toContain("Incident response");

    const undone = await runJob(revertOp, t.rigDir, { job: result.jobId }, {}, testEnv(t, dirs));
    expect(undone.exitCode).toBe(0);
    expect(await snapshot(t.rigDir)).toEqual(before);
  });

  it("a page that fails stops everything", async () => {
    const t = await start();
    const before = await snapshot(t.rigDir);
    const { "https://owasp.org/www-community/Access_Control": _gone, ...rest } = ALL_PAGES;
    const result = await approve(t, rest);
    expect(result).toMatchObject({ exitCode: 1, commits: 0 });
    expect((result.planReport as ApproveReport).unreadable).toEqual([
      expect.objectContaining({
        url: "https://owasp.org/www-community/Access_Control",
        topics: ["identity-policies"],
      }),
    ]);
    expect(await snapshot(t.rigDir)).toEqual(before);
  });

  it("refuses topics without any source, and a page or an empty list from --no-research helps", async () => {
    const without = UPDATE.replace(
      / {4}- node: identity-policies[\s\S]*?(?= {4}- node:)/,
      "",
    ).replace("  sites: [owasp.org]\n", "");
    const t = await start(without);
    const refused = await refusal(t);
    expect(refused).toMatchObject({ exitCode: 3 });
    expect(refused?.message).toContain(
      'cannot approve yet; no source was found for: "Identity policies" (identity-policies). Add a page with rig plan edit, remove the topic, or run rig research aws-mini --pending',
    );
    const dry = await dryRunJob(approveOp, t.rigDir, {}, {}, testEnv(t, dirs));
    expect(dry.exitCode).toBe(3);

    // The same changes, made without a search: there was no list to fill.
    edit(t, "curriculum.yaml", (text) =>
      text.replace(/^ {2}sources:\n[\s\S]*?(?=^ {2}leftOut:)/m, ""),
    );
    await t.git("commit", "-qam", "no search");
    const result = await approve(t);
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect(result.asked).toEqual([WAITING]);
  });

  it("moves a renamed topic and adds to the sources it has", async () => {
    const page = "https://docs.aws.amazon.com/vpc/latest/userguide/how-it-works.html";
    const t = await start(`pendingChangeSet:
  note: A clearer name
  changes:
    - { type: rename, id: vpc-basics, newId: vpc-fundamentals, title: VPC fundamentals }
  sources:
    - node: vpc-fundamentals
      planned:
        - id: how-vpc-works
          via: { type: web, tool: web, url: "${page}" }
          title: How Amazon VPC works
          mediaType: text/html
          why: Shows the parts together.
          openedAt: 2026-12-24T09:00:00Z
          chars: 5000
`);
    const old = (await course(t)).content.get("vpc-basics");
    const lesson = readFileSync(join(t.rigDir, "nodes/vpc-basics/L0.md"));
    const failed = await approve(t, { [WAITING]: {} });
    // The page belongs to the waiting changes, where the topic has its new name.
    expect((failed.planReport as ApproveReport).unreadable?.[0]?.topics).toEqual([
      "vpc-fundamentals",
    ]);
    const result = await approve(t, { [WAITING]: {}, [page]: {} });
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    const rig = await course(t);
    const now = rig.content.get("vpc-fundamentals");
    expect(rig.content.has("vpc-basics")).toBe(false);
    expect(now?.planned.map(({ id }) => id)).toEqual([
      ...(old?.planned ?? []).map(({ id }) => id),
      "how-vpc-works",
    ]);
    expect(now?.sources).toHaveLength(old?.sources.length ?? -1);
    expect(readFileSync(join(t.rigDir, "nodes/vpc-fundamentals/L0.md"))).toEqual(lesson);
  });

  it("a dry run lists the changes and the sites, and opens nothing", async () => {
    const t = await start();
    const web = pageWeb(ALL_PAGES);
    const env = testEnv(t, dirs, { openPage: web.openPage });
    const dry = await dryRunJob(approveOp, t.rigDir, {}, {}, env);
    expect(dry.exitCode).toBe(0);
    expect(dry.notes.join("\n")).toContain('+ add chapter "Security" (security) with 3 topics');
    expect(dry.notes).toEqual(expect.arrayContaining(["  owasp.org", "  www.example.org"]));
    expect(web.asked).toEqual([]);
    expect(await t.git("status", "--porcelain")).toBe("");
  });

  it("after the learner took topics out, only the rest is applied", async () => {
    const t = await start();
    const edits = [{ type: "remove-new", id: "security" }];
    const env = testEnv(t, dirs);
    expect((await runJob(planEditOp, t.rigDir, { edits }, {}, env)).exitCode).toBe(0);
    const result = await approve(t);
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect((result.planReport as ApproveReport).addedSites).toEqual(["www.example.org"]);
    const rig = await course(t);
    expect(rig.curriculum?.tracks.map(({ id }) => id)).toEqual(["networking", "compute"]);
    expect(rig.manifest.phases.at(-1)).toMatchObject({
      args: { level: "L1", tracks: ["compute"] },
    });
  });

  it("a course without a research file gets one only for what was left out", async () => {
    temp = await makeCourseRepo({ status: "approved", contract: "^1.4.0" });
    edit(temp, "curriculum.yaml", (text) =>
      JSON.stringify({
        ...JSON.parse(text),
        pendingChangeSet: {
          note: "More",
          changes: [
            {
              type: "add",
              track: "roots",
              node: { id: "compost", title: "Compost", summary: "Food." },
            },
          ],
          leftOut: [{ title: "Worms", why: "Another course." }],
        },
      }),
    );
    await temp.git("commit", "-qam", "changes");
    const result = await approve(temp, {});
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect((await course(temp)).research?.leftOut).toEqual([
      { title: "Worms", why: "Another course." },
    ]);
  });
});
