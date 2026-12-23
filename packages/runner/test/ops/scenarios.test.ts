// @module-tag git
import { join } from "node:path";
import { loadRig, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { expect, it } from "vitest";
import { createScriptedAdapter } from "../../src/agent/scripted.js";
import { planScenarios } from "../../src/assess/plan.js";
import { scenariosPrompt } from "../../src/assess/prompt.js";
import { assessOp } from "../../src/ops/assess.js";
import { runJob } from "../../src/pipeline/job.js";
import { AUTHOR_SKILLS } from "../helpers/author.js";
import { scenario } from "../helpers/scenario.js";
import { FIXTURES, makeTempRig } from "../helpers/temp-repo.js";
import { makeJobDirs, snapshot, testEnv } from "../helpers/test-ops.js";

const boss = "networking-boss";
const args = { what: "scenarios", node: boss } as const;

it("tops up active scenarios and respects track readiness and context size", async () => {
  const { rig } = await loadRig(await createFsReader(join(FIXTURES, "aws-mini")));
  if (rig === undefined) throw new Error("fixture missing");
  expect(planScenarios(rig, args).tasks).toMatchObject([{ data: { add: 3, track: "networking" } }]);
  expect(planScenarios(rig, { ...args, count: 1 }).skipped).toEqual([
    { node: boss, reason: "already has 1 scenarios", code: "complete" },
  ]);
  expect(
    planScenarios(rig, { what: "scenarios", tracks: ["compute"], level: "L1" }).skipped,
  ).toMatchObject([{ reason: "write L1 for instance-basics first" }]);
  expect(
    await scenariosPrompt(rig, { ...args, track: "networking", add: 1 }, async () =>
      "é".repeat(600_000),
    ),
  ).toBeUndefined();
});

it("writes only boss practice and checks rubric and unique property ids before committing", async () => {
  const temp = await makeTempRig("aws-mini");
  const dirs = await makeJobDirs();
  try {
    const before = await snapshot(temp.rigDir);
    const file = `nodes/${boss}/practice.yaml`;
    const valid = [
      scenario("first-design", "First design"),
      scenario("second-design", "Second design"),
      scenario("third-design", "Third design"),
    ];
    const invalid = scenario("first-design", "First design");
    invalid.payload.rubric.passPoints = 4;
    invalid.payload.title = "  A three-tier network for a payments API  ";
    const duplicate = invalid.payload.rubric.dimensions[1]?.properties[1];
    if (duplicate !== undefined) duplicate.id = "order";
    let calls = 0;
    const adapter = createScriptedAdapter({
      script: (spec) => {
        expect(spec.outputSchema).toHaveProperty("properties.scenarios");
        expect(spec.prompt).toContain("Virtual private clouds L0");
        expect(spec.prompt).not.toContain("## Compute");
        if (calls === 1) {
          expect(spec.prompt).toContain("scenario.id.duplicate");
          expect(spec.prompt).toContain("assess.scenario.rubric");
          expect(spec.prompt).toContain("assess.scenario.duplicate");
          expect(spec.prompt).toContain("assess.scenarios.count");
        }
        return [
          {
            type: "structured_output",
            value: { scenarios: calls++ === 0 ? [invalid, valid[1]] : valid },
          },
        ];
      },
    });
    const result = await runJob(
      assessOp,
      temp.rigDir,
      args,
      {},
      testEnv(temp, dirs, { adapter, skillsDir: AUTHOR_SKILLS }),
    );
    expect(result).toMatchObject({ exitCode: 0, commits: 1 });
    expect(calls).toBe(2);
    const after = await snapshot(temp.rigDir);
    expect({ ...after, [file]: before[file] }).toEqual(before);
    const { rig } = await loadRig(await createFsReader(temp.rigDir));
    if (rig === undefined) throw new Error("rig missing");
    expect(validateRig(rig)).toEqual([]);
    expect(
      rig.content
        .get(boss)
        ?.practice.slice(-3)
        .map(({ role, level }) => [role, level]),
    ).toEqual(Array.from({ length: 3 }, () => ["scenario", undefined]));
  } finally {
    await temp.cleanup();
    await dirs.cleanup();
  }
}, 60000);
