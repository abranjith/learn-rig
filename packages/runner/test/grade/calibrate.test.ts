// @module-tag git
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type GradeAgentOutput,
  type GradeResult,
  parseJobLog,
  type ScenarioPayload,
  scenarioPayloadSchema,
} from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createScriptedAdapter } from "../../src/agent/scripted.js";
import { type AgentEventDraft, toAgentPlatform } from "../../src/agent/types.js";
import { calibrationReport, runCalibration } from "../../src/grade/calibrate.js";
import { createJobIdFactory } from "../../src/job/ids.js";
import { silentLogger } from "../../src/job/logger.js";
import type { RunnerEnv } from "../../src/pipeline/context.js";
import { createSourceReaders } from "../../src/sources/readers.js";
import { AUTHOR_SKILLS } from "../helpers/author.js";
import { FIXTURES } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, usageEvent } from "../helpers/test-ops.js";

const SCENARIO: ScenarioPayload = scenarioPayloadSchema.parse({
  title: "T",
  prompt: "P",
  template: [{ id: "a", label: "A", guidance: "G" }],
  rubric: {
    dimensions: [
      {
        id: "d1",
        label: "One",
        properties: [
          { id: "p1", text: "x", points: 2 },
          { id: "p2", text: "y", points: 1 },
        ],
      },
      { id: "d2", label: "Two", properties: [{ id: "p3", text: "z", points: 2 }] },
    ],
    passPoints: 3,
  },
  reference: "R",
});
const SCENARIOS = new Map([["sc", SCENARIO]]);

/** A grade whose met properties are `met` (scored like the runner does). */
function gradeWith(met: readonly string[]): GradeResult {
  const dims = SCENARIO.rubric.dimensions.map((d) => {
    const properties = d.properties.map((p) => ({
      id: p.id,
      text: p.text,
      points: p.points,
      met: met.includes(p.id),
      carried: false,
      evidence: [],
    }));
    const score = properties.filter((p) => p.met).reduce((s, p) => s + p.points, 0);
    const maxScore = properties.reduce((s, p) => s + p.points, 0);
    return { id: d.id, label: d.label, score, maxScore, properties };
  });
  const score = dims.reduce((s, d) => s + d.score, 0);
  return {
    version: 1,
    scenario: { id: "sc", contentHash: `sha256:${"0".repeat(64)}` },
    round: 1,
    dimensions: dims,
    score,
    maxScore: 5,
    passPoints: 3,
    passed: score >= 3,
    summary: "s",
    gaps: [],
    followUps: [],
    grader: { opVersion: "1.0.0", agent: "a", agentVersion: "1", model: "m" },
  };
}

describe("calibrationReport", () => {
  it.each([
    {
      name: "perfect agreement",
      hand: ["p1", "p3"],
      grader: ["p1", "p3"],
      within: true,
      passAgreed: 1,
      propertyAgreed: 3,
    },
    {
      name: "one dimension off by 2",
      hand: ["p1", "p3"],
      grader: ["p1"],
      within: false,
      passAgreed: 0,
      propertyAgreed: 2,
    },
    {
      name: "off by 1 is within target",
      hand: ["p1", "p2"],
      grader: ["p1"],
      within: true,
      passAgreed: 0,
      propertyAgreed: 2,
    },
  ])("$name", ({ hand, grader, within, passAgreed, propertyAgreed }) => {
    const report = calibrationReport(
      [{ scenario: "sc", case: "c", met: hand, grade: gradeWith(grader), costUsd: 0.1 }],
      SCENARIOS,
    );
    expect(report.overall).toMatchObject({
      graded: 1,
      failed: 0,
      withinTarget: within,
      passAgreement: { agreed: passAgreed, total: 1 },
      propertyAgreement: { agreed: propertyAgreed, total: 3 },
      dimensionsTotal: 2,
      costUsd: 0.1,
    });
  });

  it("lists a failed case without counting it, and summarizes each dimension", () => {
    const report = calibrationReport(
      [
        { scenario: "sc", case: "ok", met: ["p1", "p3"], grade: gradeWith(["p1"]), costUsd: 0.1 },
        { scenario: "sc", case: "ok2", met: ["p1"], grade: gradeWith(["p1"]), costUsd: 0.1 },
        {
          scenario: "sc",
          case: "broken",
          met: ["p1"],
          error: { code: "agent_failed", message: "no" },
          costUsd: 0.05,
        },
        { scenario: "unknown", case: "x", met: [], costUsd: 0 },
      ],
      SCENARIOS,
    );
    expect(report.cases).toHaveLength(3);
    expect(report.cases[2]).toMatchObject({
      graded: false,
      error: { code: "agent_failed" },
      handPassed: false,
    });
    expect(report.overall).toMatchObject({ graded: 2, failed: 1, withinTarget: false });
    expect(report.overall.costUsd).toBeCloseTo(0.25);
    const d2 = report.dimensions.find((d) => d.id === "d2");
    expect(d2).toMatchObject({ cases: 2, meanAbsDiff: 1, maxDiff: 2, withinOne: 0.5 });
    expect(report.cases[0]?.dimensions[1]).toEqual({
      id: "d2",
      label: "Two",
      hand: 2,
      grader: 0,
      diff: -2,
    });
  });

  it("is not within target with nothing graded", () => {
    const report = calibrationReport(
      [
        {
          scenario: "sc",
          case: "c",
          met: [],
          error: { code: "agent_failed", message: "x" },
          costUsd: 0,
        },
      ],
      SCENARIOS,
    );
    expect(report.overall.withinTarget).toBe(false);
  });
});

/** Outputs that agree with the aws-mini hand grades, chosen by the answer in the prompt. */
function agreeingOutput(prompt: string): GradeAgentOutput {
  const quotes: Record<string, { section: string; quote: string }> = prompt.includes(
    "hold only the load balancer",
  )
    ? {
        "private-tiers": { section: "layout", quote: "sit in private subnets in both zones" },
        "public-lb": { section: "layout", quote: "hold only the load balancer" },
        "two-zones": { section: "failure", quote: "Every tier runs in two zones" },
        egress: { section: "routing", quote: "through a NAT gateway in its own zone" },
      }
    : prompt.includes("Everything is spread over two")
      ? {
          "private-tiers": { section: "layout", quote: "the database go in private subnets" },
          "two-zones": { section: "layout", quote: "Everything is spread over two" },
        }
      : {};
  const ids = ["private-tiers", "public-lb", "two-zones", "egress"];
  const missed = ids.filter((id) => quotes[id] === undefined);
  const probe = missed.length > 0 ? missed : ["egress"];
  return {
    properties: ids.map((id) => {
      const quote = quotes[id];
      return { id, met: quote !== undefined, evidence: quote === undefined ? [] : [quote] };
    }),
    gaps: [],
    summary: "Here is how it went.",
    followUps: [
      { question: "What would you change first?", properties: probe },
      { question: "What would fail next?", properties: probe },
    ],
  };
}

let dirs: JobDirs;
let rigDir: string;

beforeEach(async () => {
  dirs = await makeJobDirs();
  rigDir = await mkdtemp(join(tmpdir(), "learn-rig-calibrate-"));
  await cp(join(FIXTURES, "aws-mini"), rigDir, { recursive: true });
});
afterEach(async () => {
  await dirs.cleanup();
  await rm(rigDir, { recursive: true, force: true, maxRetries: 3 });
});

function env(script: (prompt: string) => AgentEventDraft[]): RunnerEnv & {
  adapter: ReturnType<typeof createScriptedAdapter>;
} {
  return {
    registry: {},
    jobsDir: dirs.jobsDir,
    locksDir: dirs.locksDir,
    tmpDir: dirs.tmpDir,
    logger: silentLogger(),
    clock: () => new Date(),
    newJobId: createJobIdFactory(),
    platform: toAgentPlatform(process.platform),
    readers: (setup) =>
      createSourceReaders({
        ...setup,
        userAgent: "learn-rig/test",
        clientVersion: "0.0.0",
        fetch: () => Promise.reject(new Error("no network in tests")),
      }),
    pageTool: () => Promise.reject(new Error("grading never opens pages")),
    openPage: () => Promise.reject(new Error("no web in this test")),
    skillsDir: AUTHOR_SKILLS,
    adapter: createScriptedAdapter({ script: (spec) => script(spec.prompt) }),
  };
}

const agreeing = (prompt: string): AgentEventDraft[] => [
  { type: "structured_output", value: agreeingOutput(prompt) },
  usageEvent(0.01),
];

describe("runCalibration", () => {
  it("grades every aws-mini case in one job and reports the spread", async () => {
    const e = env(agreeing);
    const result = await runCalibration({
      rigDir,
      args: { calibrate: true },
      options: {},
      env: e,
    });
    expect(result).toMatchObject({ status: "succeeded", exitCode: 0, problems: [] });
    expect(e.adapter.calls).toHaveLength(3);
    expect(result.report?.cases.map((c) => c.case)).toEqual(["strong", "partial", "weak"]);
    expect(result.report?.overall).toMatchObject({
      graded: 3,
      failed: 0,
      withinTarget: true,
      propertyAgreement: { agreed: 12, total: 12 },
      passAgreement: { agreed: 3, total: 3 },
    });
    expect(result.costUsd).toBeCloseTo(0.03);

    const text = await readFile(result.logPath ?? "", "utf8");
    const { events, invalidLines } = parseJobLog(text);
    expect(invalidLines).toEqual([]);
    expect(events.filter((ev) => ev.type === "task_start").map((ev) => ev.scope)).toEqual(
      expect.arrayContaining([
        "calibrate:sc-three-tier-network/strong",
        "calibrate:sc-three-tier-network/partial",
        "calibrate:sc-three-tier-network/weak",
      ]),
    );
    expect(events.at(-1)).toMatchObject({ type: "job_end", commits: 0, exitCode: 0 });
    expect(text).not.toContain("hold only the load balancer");
  });

  it("filters by case and scenario", async () => {
    const e = env(agreeing);
    const one = await runCalibration({
      rigDir,
      args: { calibrate: true, scenario: "sc-three-tier-network", case: "partial" },
      options: {},
      env: e,
    });
    expect(one.report?.cases.map((c) => c.case)).toEqual(["partial"]);
    const none = await runCalibration({
      rigDir,
      args: { calibrate: true, case: "nope" },
      options: {},
      env: e,
    });
    expect(none).toMatchObject({ exitCode: 2 });
    expect(none.problems.join("\n")).toContain("no calibration case nope");
    const other = await runCalibration({
      rigDir,
      args: { calibrate: true, scenario: "sc-other" },
      options: {},
      env: e,
    });
    expect(other.problems.join("\n")).toContain("add calibration/<scenario>.yaml");
  });

  it("exits 1 when a case fails to grade, keeping the others", async () => {
    const e = env((prompt) =>
      prompt.includes("Everything is spread over two")
        ? [{ type: "structured_output", value: { bad: true } }]
        : agreeing(prompt),
    );
    const result = await runCalibration({ rigDir, args: { calibrate: true }, options: {}, env: e });
    expect(result).toMatchObject({ status: "failed", exitCode: 1 });
    expect(result.report?.overall).toMatchObject({ graded: 2, failed: 1 });
    expect(result.report?.cases.find((c) => c.case === "partial")).toMatchObject({
      graded: false,
      error: { code: "invalid_output" },
    });
  });

  it("treats calibration warnings as errors (exit 2) and lists them", async () => {
    const path = join(rigDir, "calibration/sc-three-tier-network.yaml");
    const text = await readFile(path, "utf8");
    await writeFile(path, text.replace("met: [private-tiers, two-zones]", "met: [made-up]"));
    const result = await runCalibration({
      rigDir,
      args: { calibrate: true },
      options: {},
      env: env(agreeing),
    });
    expect(result.exitCode).toBe(2);
    expect(result.problems.join("\n")).toContain("calibration.met.unknown");
    expect(result.logPath).toBeUndefined();
  });

  it("rejects round arguments and an unavailable agent", async () => {
    const bad = await runCalibration({
      rigDir,
      args: { scenario: "sc-three-tier-network" },
      options: {},
      env: env(agreeing),
    });
    expect(bad.exitCode).toBe(2);
    const { adapter: _adapter, ...noAgent } = env(agreeing);
    const missing = await runCalibration({
      rigDir,
      args: { calibrate: true },
      options: {},
      env: noAgent,
    });
    expect(missing.exitCode).toBe(3);
  });

  it("stops the cases not yet started on a usage limit", async () => {
    const e = env(() => [
      {
        type: "error",
        code: "usage_limited",
        message: "limit",
        retryable: true,
        resetsAt: "2026-12-12T18:00:00.000Z",
      },
    ]);
    const result = await runCalibration({
      rigDir,
      args: { calibrate: true },
      options: { concurrency: 1 },
      env: e,
    });
    expect(result.exitCode).toBe(1);
    expect(e.adapter.calls).toHaveLength(1);
    expect(result.report?.cases.map((c) => c.error?.code)).toEqual([
      "usage_limited",
      "interrupted",
      "interrupted",
    ]);
  });
});
