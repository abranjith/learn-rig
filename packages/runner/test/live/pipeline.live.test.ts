import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type SourceRecord, sha256 } from "@learn-rig/contract";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { createClaudeCodeAdapter } from "../../src/adapters/claude-code/adapter.js";
import type { AgentOpDefinition } from "../../src/ops/types.js";
import { runJob } from "../../src/pipeline/job.js";
import { normalizeSourceText } from "../../src/sources/normalize.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  NOTES_FILE,
  type PoolArgs,
  testEnv,
  testPoolOp,
} from "../helpers/test-ops.js";
import { LIVE_MODEL } from "./scenarios.js";

/*
 * Opt-in (`pnpm test:live`): one `test-pool` job through the whole pipeline with the real
 * agent. The agent reads a registered local source and adds a question; the runner records
 * the source with its own hash and commits with trailers.
 */

const NODE = "exhale-underwater";
let temp: TempRig | undefined;
let dirs: JobDirs | undefined;
afterEach(async () => {
  await temp?.cleanup();
  await dirs?.cleanup();
});

function liveOp(notesFile: string): AgentOpDefinition<PoolArgs> {
  return {
    ...testPoolOp,
    async stage(ctx, task) {
      const staged = await testPoolOp.stage(ctx, task);
      return {
        ...staged,
        prompt: [
          `Read the file ${notesFile} with your file-reading tool.`,
          "Then append one new item to the `items` list in practice.yaml in your working folder, in the same YAML style as the items already there:",
          "id q-live-exhale, kind choice, role follow_up, level L0, tests b1, and a payload with a prompt, two options (ids a and b), answer [a] and an explanation, all based on what the file says.",
          'Finally write sources.json in your working folder containing exactly: [{"id":"n2","via":{"type":"local","source":"coaching-notes","path":"freestyle/breathing.md"}}]',
          "Change no other file.",
        ].join("\n"),
      };
    },
  };
}

describe("live pipeline", () => {
  it("runs a test-pool job end to end with a recorded local source", async () => {
    temp = await makeTempRig("swimming-mini");
    dirs = await makeJobDirs();
    const notesFile = join(dirs.notesDir, NOTES_FILE);
    const env = testEnv(temp, dirs, { adapter: createClaudeCodeAdapter() });
    const result = await runJob(
      liveOp(notesFile),
      temp.rigDir,
      { nodes: [NODE] },
      { model: LIVE_MODEL, maxBudgetUsd: 0.3 },
      env,
    );
    console.log(
      `LIVE: pipeline status=${result.status} attempts=${result.tasks[0]?.attempts} cost=$${result.costUsd.toFixed(4)} error=${result.tasks[0]?.error?.message ?? "-"}`,
    );

    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    const message = await temp.git("log", "-1", "--format=%B");
    expect(message).toContain("Rig-Op: test-pool");
    expect(message).toContain("Rig-Agent: claude-code");
    expect(message).toContain(`Rig-Model: ${LIVE_MODEL}`);
    const sourcesText = readFileSync(join(temp.rigDir, "nodes", NODE, "sources.yaml"), "utf8");
    const records = (parse(sourcesText) as { records: SourceRecord[] }).records;
    const n2 = records.find((record) => record.id === "n2");
    expect(n2?.hash).toBe(await sha256(normalizeSourceText(readFileSync(notesFile, "utf8"))));
    const practice = readFileSync(join(temp.rigDir, "nodes", NODE, "practice.yaml"), "utf8");
    expect(practice).toContain("q-live-exhale");
  });
});
