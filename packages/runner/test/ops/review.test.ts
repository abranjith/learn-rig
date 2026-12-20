// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRig, type Rig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { draftsInScope, reviewOp, reviewScope } from "../../src/ops/review.js";
import { PipelineError } from "../../src/pipeline/context.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, testEnv } from "../helpers/test-ops.js";

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  temp = await makeTempRig("aws-mini");
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

const loadAt = async (dir: string): Promise<Rig> => {
  const loaded = await loadRig(await createFsReader(dir));
  if (loaded.rig === undefined) throw new Error("rig did not load");
  return loaded.rig;
};
const hashes = (rig: Rig, node: string) => {
  const content = rig.content.get(node);
  return [...(content?.layers ?? []), ...(content?.overlays ?? [])].map((entry) => [
    entry.file,
    entry.contentHash,
  ]);
};
const status = (file: string) =>
  /^status: (\w+)/m.exec(readFileSync(join(temp.rigDir, file), "utf8"))?.[1];
const review = (args: Record<string, unknown>) =>
  runJob(reviewOp, temp.rigDir, { bridges: true, ...args }, {}, testEnv(temp, dirs));

describe("rig review", () => {
  it("marks a node's drafts reviewed in one commit and keeps every content hash", async () => {
    const before = await loadAt(temp.rigDir);
    const result = await review({ node: "vpc-basics" });
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 1 });
    expect(status("nodes/vpc-basics/L0.md")).toBe("reviewed");
    expect(status("nodes/vpc-basics/L1.md")).toBe("reviewed");
    expect(status("nodes/vpc-basics/bridges/azure.md")).toBe("reviewed");
    expect(status("nodes/subnets-and-routing/L0.md")).toBe("draft");
    expect(hashes(await loadAt(temp.rigDir), "vpc-basics")).toEqual(hashes(before, "vpc-basics"));
    const message = await temp.git("log", "-1", "--format=%B");
    expect(message).toContain("rig review: mark 3 files reviewed in node:vpc-basics");
    expect(message).toContain("Rig-Op: review");
    expect(message).toContain("Rig-Scope: node:vpc-basics");
    expect(message).not.toContain("Rig-Agent");
  });

  it("--level L1 only touches L1", async () => {
    const result = await review({ node: "vpc-basics", level: "L1" });
    expect(result.commits).toBe(1);
    expect(status("nodes/vpc-basics/L1.md")).toBe("reviewed");
    expect(status("nodes/vpc-basics/L0.md")).toBe("draft");
    expect(status("nodes/vpc-basics/bridges/azure.md")).toBe("draft");
  });

  it("--no-bridges leaves overlays alone", async () => {
    await review({ track: "networking", bridges: false });
    expect(status("nodes/vpc-basics/L0.md")).toBe("reviewed");
    expect(status("nodes/vpc-basics/bridges/azure.md")).toBe("draft");
    expect(status("nodes/instance-basics/L0.md")).toBe("draft");
  });

  it("an already reviewed scope makes no commit and exits 0", async () => {
    const head = await temp.git("rev-parse", "HEAD");
    const result = await review({ node: "networking-overview" });
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, commits: 0 });
    expect(result.tasks[0]?.status).toBe("skipped");
    expect(await temp.git("rev-parse", "HEAD")).toBe(head);
  });

  it("an unknown node or track exits 2", async () => {
    for (const args of [
      { node: "nope" },
      { track: "nope" },
      { track: "networking", node: "vpc-basics" },
    ]) {
      const error = await review(args).catch((cause: unknown) => cause);
      expect(error).toBeInstanceOf(PipelineError);
      expect((error as PipelineError).exitCode).toBe(2);
    }
  });

  it("an unapproved rig exits 3", async () => {
    const path = join(temp.rigDir, "curriculum.yaml");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: approved", "status: proposed"));
    await temp.git("commit", "-qam", "propose");
    const error = await review({ node: "vpc-basics" }).catch((cause: unknown) => cause);
    expect((error as PipelineError).exitCode).toBe(3);
  });

  it("the dry run lists the files it would mark", async () => {
    const result = await dryRunJob(
      reviewOp,
      temp.rigDir,
      { node: "vpc-basics", bridges: true },
      {},
      testEnv(temp, dirs),
    );
    expect(result.notes).toEqual([
      "would mark nodes/vpc-basics/L0.md reviewed",
      "would mark nodes/vpc-basics/L1.md reviewed",
      "would mark nodes/vpc-basics/bridges/azure.md reviewed",
    ]);
    const none = await dryRunJob(
      reviewOp,
      temp.rigDir,
      { node: "networking-overview", bridges: true },
      {},
      testEnv(temp, dirs),
    );
    expect(none.notes).toEqual(["nothing to review in node:networking-overview"]);
  });
});

describe("review scope helpers", () => {
  it("names the scope", () => {
    expect(reviewScope({ bridges: true })).toBe("rig");
    expect(reviewScope({ bridges: true, track: "t" })).toBe("track:t");
    expect(reviewScope({ bridges: true, node: "n", level: "L1" })).toBe("node:n/L1");
    expect(reviewScope({ bridges: true, level: "L0" })).toBe("rig/L0");
  });

  it("finds every draft in the rig, and nothing without a rig", async () => {
    const rig = await loadAt(temp.rigDir);
    const all = draftsInScope(rig, { bridges: true });
    expect(all).toContain("nodes/compute-overview/L0.md");
    expect(all).not.toContain("nodes/networking-overview/L0.md");
    expect(all).toHaveLength(8);
    expect(draftsInScope(undefined, { bridges: true })).toEqual([]);
  });
});
