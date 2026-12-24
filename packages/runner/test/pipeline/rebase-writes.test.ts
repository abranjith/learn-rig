// @module-tag git
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PlannedSource } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { EDITED_MEANWHILE, mergePendingSources } from "../../src/designer/pending-set.js";
import type { DeterministicOpDefinition } from "../../src/ops/types.js";
import { runJob } from "../../src/pipeline/job.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, testEnv } from "../helpers/test-ops.js";
import { commitUpdate } from "../helpers/update.js";

const FILE = "curriculum.yaml";
const RULES = { allowed: ["docs.aws.amazon.com", "learn.microsoft.com"], avoided: [] };

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  temp = await makeTempRig("aws-mini");
  await commitUpdate(temp);
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

const page = (id: string): PlannedSource => ({
  id,
  via: { type: "web", tool: "web", url: `https://${id}.example.org/` },
  title: id,
  mediaType: "text/html",
  why: "It helps.",
  openedAt: "2026-12-24T09:00:00Z",
  chars: 5000,
});

/** One task per topic; each writes the whole curriculum from the job's first commit. */
function mergeOp(
  options: { rebase?: boolean; between?: (task: string) => Promise<void> } = {},
): DeterministicOpDefinition<{ nodes: string[] }> & { readonly rebased: string[] } {
  const rebased: string[] = [];
  const merge = (text: string | undefined, node: string) => {
    const change = { nodes: [node], entries: { [node]: [page(node)] } };
    const merged = mergePendingSources(text ?? "", change, RULES);
    if ("problem" in merged) throw new Error(merged.problem);
    return { [FILE]: merged.text };
  };
  return {
    rebased,
    name: "test-merge",
    version: "1.0.0",
    mode: "deterministic",
    argsSchema: z.strictObject({ nodes: z.array(z.string()) }),
    requiresApproved: false,
    planTasks: async ({ args }) => args.nodes.map((id) => ({ id, scope: `node:${id}`, nodes: [] })),
    async apply(ctx, task) {
      const writes = merge(await ctx.readHead(FILE), task.id);
      await options.between?.(task.id);
      return { writes, message: `sources of ${task.id}` };
    },
    ...(options.rebase === false
      ? {}
      : {
          async rebaseWrites(_ctx, task, _writes, read) {
            rebased.push(task.id);
            expect(await read("nope.yaml")).toBeUndefined();
            return merge(await read(FILE), task.id);
          },
        }),
  };
}

const run = (op: ReturnType<typeof mergeOp>, nodes: string[]) =>
  runJob(op, temp.rigDir, { nodes }, { concurrency: 1 }, testEnv(temp, dirs));
const saved = async () => {
  const text = await readFile(join(temp.rigDir, FILE), "utf8");
  const { pendingChangeSet } = parse(text) as {
    pendingChangeSet?: { sources: { node: string; planned: { id: string }[] }[]; sites: string[] };
  };
  return pendingChangeSet;
};

describe("rebaseWrites", { timeout: 60_000 }, () => {
  it.each([[["identity-policies", "instance-basics"]], [["instance-basics", "identity-policies"]]])(
    "two tasks that write one file both land: %j",
    async (nodes) => {
      const op = mergeOp();
      const result = await run(op, nodes);
      expect(result).toMatchObject({ status: "succeeded", commits: 2 });
      expect(op.rebased).toEqual([nodes[1]]);
      const set = await saved();
      expect(set?.sources.map(({ node, planned }) => [node, planned[0]?.id])).toEqual([
        ["security-overview", "iam-introduction"],
        ["identity-policies", "identity-policies"],
        ["instance-basics", "instance-basics"],
      ]);
      expect(set?.sites).toEqual(["identity-policies.example.org", "instance-basics.example.org"]);
    },
  );

  it("isn't called when nothing was committed in between", async () => {
    const op = mergeOp();
    expect(await run(op, ["instance-basics"])).toMatchObject({ status: "succeeded" });
    expect(op.rebased).toEqual([]);
  });

  it("without it, the last task replaces the file as before", async () => {
    const op = mergeOp({ rebase: false });
    expect(await run(op, ["identity-policies", "instance-basics"])).toMatchObject({ commits: 2 });
    expect((await saved())?.sources[1]?.planned[0]?.id).toBe("policy-evaluation");
  });

  it("a set dropped in between fails the task and leaves the file alone", async () => {
    const path = join(temp.rigDir, FILE);
    const dropped = (await readFile(path, "utf8")).split("# A waiting update")[0] ?? "";
    const op = mergeOp({
      between: async () => {
        await writeFile(path, dropped);
        await temp.git("commit", "-qam", "drop the changes");
      },
    });
    const result = await run(op, ["instance-basics"]);
    expect(result).toMatchObject({ status: "failed", exitCode: 1, commits: 0 });
    expect(result.tasks[0]?.error).toEqual({ code: "commit", message: EDITED_MEANWHILE });
    expect(await readFile(path, "utf8")).toBe(dropped);
    expect((await temp.git("status", "--porcelain")).trim()).toBe("");
  });

  it("a rebase that writes outside the task's folders is refused", async () => {
    const op = {
      ...mergeOp(),
      rebaseWrites: async () => ({ "nodes/vpc-basics/L0.md": "x" }),
    };
    const result = await run(op, ["identity-policies", "instance-basics"]);
    expect(result.tasks[1]?.error?.message).toContain("write.outside-scope");
  });
});
