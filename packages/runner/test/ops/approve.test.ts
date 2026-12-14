import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { curriculumSchema, loadRig, type Rig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { approveOp, approveStatus, planApproval } from "../../src/ops/approve.js";
import { getOp } from "../../src/ops/registry.js";
import { revertOp } from "../../src/ops/revert.js";
import { reviewOp } from "../../src/ops/review.js";
import type { PipelineError } from "../../src/pipeline/context.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { makeTempRig, type PaperRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, snapshot, testEnv } from "../helpers/test-ops.js";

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
  runJob(approveOp, t.rigDir, {}, {}, testEnv(t, dirs, extra));
const proposed = (text: string) => text.replace("status: approved", "status: proposed");

describe("rig approve", { timeout: 60_000 }, () => {
  it("is registered as a deterministic op that does not need approval", () => {
    expect(getOp("approve")).toBe(approveOp);
    expect(approveOp).toMatchObject({
      mode: "deterministic",
      version: "1.0.0",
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
    expect(await t.git("log", "-1", "--format=%s")).toBe("rig approve: change set (4 changes)");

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
    const made = await makeTempRig("aws-mini");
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
      "would apply the pending change set:",
      '  + add "Network peering" (peering) to networking after subnets-and-routing',
      "  ~ rename vpc-basics → vpc-fundamentals",
      "  - retire instance-basics",
      "  ⇅ reorder networking: networking-overview, vpc-fundamentals, peering, subnets-and-routing, networking-boss",
      "would move nodes/vpc-basics/ to nodes/vpc-fundamentals/",
    ]);
    expect(await snapshot(t.rigDir)).toEqual(before);
  });

  it("rig revert of the approve job restores the proposed state or the pending set exactly", async () => {
    for (const [name, edit] of [
      ["swimming-mini", proposed],
      ["aws-mini", (text: string) => `${text}${PENDING}`],
    ] as const) {
      const t = await rigWith(name, edit);
      const before = await snapshot(t.rigDir);
      const result = await approve(t);
      expect(result.commits).toBe(1);
      const reverted = await runJob(
        revertOp,
        t.rigDir,
        { job: result.jobId },
        {},
        testEnv(t, dirs),
      );
      expect(reverted.exitCode).toBe(0);
      expect(await snapshot(t.rigDir)).toEqual(before);
      await t.cleanup();
      temp = undefined;
    }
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
    expect(planApproval(undefined, "status: proposed\n")).toEqual({ kind: "nothing" });
  });
});
