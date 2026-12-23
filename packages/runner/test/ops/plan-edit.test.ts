// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { planEditArgsSchema } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { planEditOp, setContractRange } from "../../src/ops/plan-edit.js";
import { researchOp } from "../../src/ops/research.js";
import { revertOp } from "../../src/ops/revert.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { SKILLS_DIR } from "../../src/skills/load.js";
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
      {},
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
