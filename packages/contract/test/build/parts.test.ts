import { expect, it } from "vitest";
import { buildParts, buildTotals, jobLogEventSchema, phaseJob } from "../../src/index.js";
import { course } from "../helpers/course.js";

it("counts repeated parts once and leaves unsupported parts visible", async () => {
  const rig = await course();
  const phases = rig.manifest.phases;
  const twice = { ...rig, manifest: { ...rig.manifest, phases: [...phases, ...phases] } };
  expect(buildTotals(twice)).toEqual(buildTotals(rig));
  expect(buildParts(twice, { availableOps: [] }).every((p) => p.state === "unsupported")).toBe(
    true,
  );
  expect(phaseJob({ id: "first", title: "First", op: "author", args: {} })).toHaveProperty(
    "problem",
  );
});
it("bounds build log lists and states", () => {
  const base = { v: 1, jobId: "01J00000000000000000000000", seq: 1, at: "2026-12-23T00:00:00Z" };
  const part = { part: "start", index: 1, of: 1, done: 0, total: 1 };
  const end = {
    ...base,
    ...part,
    type: "part_end",
    status: "complete",
    jobs: [],
    costUsd: 0,
    failed: [],
    skipped: [],
  };
  const state = {
    ...base,
    type: "build_state",
    state: "finished",
    reason: "complete",
    message: "Done",
  };
  const count = { done: 0, total: 1 };
  for (const event of [
    end,
    state,
    { ...base, ...part, type: "part_start", childJobId: base.jobId, unit: "lesson" },
    { ...base, type: "build_plan", parts: [], totals: { lessons: count, challenges: count } },
  ])
    expect(jobLogEventSchema.safeParse(event).success).toBe(true);
  expect(jobLogEventSchema.safeParse({ ...state, state: "gone" }).success).toBe(false);
  expect(
    jobLogEventSchema.safeParse({
      ...end,
      failed: Array(201).fill({ scope: "start", node: "topic", code: "test", message: "failed" }),
    }).success,
  ).toBe(false);
});
