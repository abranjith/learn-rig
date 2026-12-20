// @module-tag git
import { cp, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type GradeResult, gradeOutcomeSchema } from "@learn-rig/contract";
import { createScriptedAdapter, type ScriptedAdapter } from "@learn-rig/runner";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_GRADE_FILE_BYTES } from "../src/commands/grade.js";
import { gradeSummaryLine } from "../src/grade-print.js";
import { rig, tempDir } from "./helpers/io.js";

const fixture = new URL("../../../fixtures/rigs/aws-mini/", import.meta.url);
const SCENARIO = "sc-three-tier-network";
const MARKER = "Quokka-marker sentence";
const SECTIONS = {
  layout: `One VPC; the application servers and the database sit in private subnets. ${MARKER}.`,
  routing: "Private route tables send outbound traffic through a NAT gateway in each zone.",
  failure: "Losing a zone leaves the other zone serving.",
};
const OUTPUT = {
  properties: [
    {
      id: "private-tiers",
      met: true,
      evidence: [{ section: "layout", quote: "the database sit in private subnets" }],
    },
    { id: "public-lb", met: false, evidence: [] },
    { id: "two-zones", met: false, evidence: [] },
    {
      id: "egress",
      met: true,
      evidence: [{ section: "routing", quote: "outbound traffic through a NAT gateway" }],
    },
  ],
  gaps: [],
  summary: "A good start.",
  followUps: [
    { question: "What faces the internet?", properties: ["public-lb"] },
    { question: "How many zones per tier?", properties: ["two-zones"] },
  ],
};

let cwd: string;
let rigDir: string;

beforeEach(async () => {
  cwd = tempDir();
  // A plain folder outside git: grading needs no repository.
  rigDir = join(cwd, "aws-mini");
  await cp(fixture, rigDir, { recursive: true });
  await writeFile(join(cwd, "answer.json"), JSON.stringify({ sections: SECTIONS }));
});

function agent(outputs: unknown[]): ScriptedAdapter {
  let call = 0;
  return createScriptedAdapter({
    script: () => [
      { type: "structured_output", value: outputs[Math.min(call++, outputs.length - 1)] },
    ],
  });
}

async function grade(args: readonly string[], adapter = agent([OUTPUT])) {
  const result = await rig(["grade", rigDir, "--scenario", SCENARIO, ...args], {
    cwd,
    services: { adapter },
  });
  return { ...result, adapter };
}

describe("rig grade", () => {
  it("prints the outcome JSON for round 1, then grades round 2 from it", async () => {
    const first = await grade(["--submission", "answer.json"]);
    expect(first.code).toBe(0);
    const outcome = gradeOutcomeSchema.parse(JSON.parse(first.out));
    if (!outcome.ok) throw new Error("expected a grade");
    expect(outcome.result).toMatchObject({ round: 1, score: 3, maxScore: 6, passed: false });
    expect(first.err).not.toContain("Quokka");

    const round1: GradeResult = outcome.result;
    await writeFile(
      join(cwd, "followup.yaml"),
      `round1: ${JSON.stringify(round1)}\nanswers:\n  - question: 2\n    text: Every tier runs in two zones.\n`,
    );
    const second = await grade(
      ["--submission", "answer.json", "--followup", "followup.yaml"],
      agent([
        {
          properties: [
            {
              id: "two-zones",
              met: true,
              evidence: [{ followUp: 2, quote: "every tier runs in two zones" }],
            },
            { id: "public-lb", met: false, evidence: [] },
          ],
          gaps: [],
          summary: "Better.",
          followUps: [],
        },
      ]),
    );
    expect(second.code).toBe(0);
    expect(JSON.parse(second.out)).toMatchObject({
      ok: true,
      result: { round: 2, score: 5, passed: true },
    });
  });

  it("reads a YAML submission and writes --out with a one-line summary", async () => {
    await writeFile(
      join(cwd, "answer.yaml"),
      `sections:\n  layout: "${SECTIONS.layout}"\n  routing: "${SECTIONS.routing}"\n  failure: "${SECTIONS.failure}"\n`,
    );
    const result = await grade(["--submission", "answer.yaml", "--out", "grade.json"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe(`Graded ${SCENARIO} round 1: 3/6 (pass 4): not passed\n`);
    const written = gradeOutcomeSchema.parse(
      JSON.parse(await readFile(join(cwd, "grade.json"), "utf8")),
    );
    expect(written.ok).toBe(true);
    if (process.platform !== "win32") {
      expect((await stat(join(cwd, "grade.json"))).mode & 0o777).toBe(0o600);
    }
  });

  it("writes --out on failure too: a stale hash is exit 3 scenario_changed", async () => {
    const result = await grade([
      "--submission",
      "answer.json",
      "--expect-hash",
      `sha256:${"0".repeat(64)}`,
      "--out",
      "grade.json",
    ]);
    expect(result.code).toBe(3);
    expect(result.out).toMatch(/^Not graded: the scenario sc-three-tier-network changed/);
    expect(result.err).toContain("scenario_changed");
    expect(JSON.parse(await readFile(join(cwd, "grade.json"), "utf8"))).toMatchObject({
      ok: false,
      error: { code: "scenario_changed" },
    });
    expect(result.adapter.calls).toHaveLength(0);
  });

  it("fails with exit 1 and invalid_output when the grader keeps failing", async () => {
    const result = await grade(["--submission", "answer.json"], agent([{ bad: true }]));
    expect(result.code).toBe(1);
    expect(JSON.parse(result.out)).toMatchObject({ ok: false, error: { code: "invalid_output" } });
  });

  it("rejects bad files with exit 2, naming the field and not the text", async () => {
    await writeFile(join(cwd, "bad.json"), JSON.stringify({ sections: { layout: 5 }, extra: 1 }));
    const bad = await grade(["--submission", "bad.json", "--out", "grade.json"]);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain("--submission");
    expect(bad.err).toContain("sections.layout");
    expect(JSON.parse(await readFile(join(cwd, "grade.json"), "utf8"))).toMatchObject({
      error: { code: "invalid_input" },
    });

    await writeFile(join(cwd, "broken.yaml"), `sections: [${MARKER}`);
    const broken = await grade(["--submission", "broken.yaml"]);
    expect(broken.code).toBe(2);
    expect(broken.err).toContain("not valid YAML or JSON");
    expect(broken.err).not.toContain("Quokka");

    await writeFile(join(cwd, "big.json"), "x".repeat(MAX_GRADE_FILE_BYTES + 1));
    expect((await grade(["--submission", "big.json"])).err).toContain("the limit is");
    expect((await grade(["--submission", "missing.json"])).err).toContain("no such file");

    const extra = await grade(["--submission", "answer.json", "--followup", "answer.json"]);
    expect(extra.code).toBe(2);
    expect(extra.err).toContain("--followup");
  });

  it("reports a section mismatch as exit 2 in the outcome", async () => {
    await writeFile(join(cwd, "short.json"), JSON.stringify({ sections: { layout: "x" } }));
    const result = await grade(["--submission", "short.json"]);
    expect(result.code).toBe(2);
    expect(JSON.parse(result.out)).toMatchObject({
      ok: false,
      error: { code: "invalid_input", message: expect.stringContaining("missing sections") },
    });
  });

  it("describes a dry run without running the agent", async () => {
    const result = await grade(["--submission", "answer.json", "--dry-run"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain(`would grade ${SCENARIO} round 1`);
    expect(result.out).toContain("characters on stdin");
    expect(result.out).not.toContain("Quokka");
    expect(result.adapter.calls).toHaveLength(0);
    const json = await grade(["--submission", "answer.json", "--dry-run", "--json"]);
    expect(JSON.parse(json.out)).toMatchObject({ exitCode: 0, scenario: { id: SCENARIO } });
    const unknown = await rig(
      ["grade", rigDir, "--scenario", "sc-nope", "--submission", "answer.json", "--dry-run"],
      { cwd, services: { adapter: agent([OUTPUT]) } },
    );
    expect(unknown.code).toBe(2);
    expect(unknown.out).toContain("no scenario sc-nope");
  });

  it("lists its flags in --help", async () => {
    const help = await rig(["grade", "--help"]);
    for (const flag of [
      "--scenario",
      "--submission",
      "--followup",
      "--expect-hash",
      "--out",
      "--json",
      "--dry-run",
      "--model",
      "--max-budget-usd",
    ]) {
      expect(help.out).toContain(flag);
    }
    expect(help.out).not.toContain("--git-init");
    expect(help.out).not.toContain("--job-id");
  });
});

/** A grader that agrees with the hand grades of strong and weak, and misses one on partial. */
function calibrationAgent(): ScriptedAdapter {
  return createScriptedAdapter({
    script: (spec) => {
      const strong = spec.prompt.includes("hold only the load balancer");
      const partial = spec.prompt.includes("Everything is spread over two");
      const met: Record<string, { section: string; quote: string }> = strong
        ? {
            "private-tiers": { section: "layout", quote: "sit in private subnets in both zones" },
            "public-lb": { section: "layout", quote: "hold only the load balancer" },
            "two-zones": { section: "failure", quote: "Every tier runs in two zones" },
            egress: { section: "routing", quote: "through a NAT gateway in its own zone" },
          }
        : partial
          ? { "private-tiers": { section: "layout", quote: "the database go in private subnets" } }
          : {};
      const ids = ["private-tiers", "public-lb", "two-zones", "egress"];
      const probe = ids.filter((id) => met[id] === undefined);
      return [
        {
          type: "structured_output",
          value: {
            properties: ids.map((id) => ({
              id,
              met: met[id] !== undefined,
              evidence: met[id] === undefined ? [] : [met[id]],
            })),
            gaps: [],
            summary: "Noted.",
            followUps: [
              { question: "What next?", properties: probe.length > 0 ? probe : ["egress"] },
              { question: "What then?", properties: probe.length > 0 ? probe : ["egress"] },
            ],
          },
        },
        {
          type: "usage",
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costUsd: 0.01,
        },
      ];
    },
  });
}

describe("rig grade --calibrate", () => {
  const calibrate = (args: readonly string[], adapter = calibrationAgent()) =>
    rig(["grade", rigDir, "--calibrate", ...args], { cwd, services: { adapter } });

  it("prints a table of hand/grader points and the summary", async () => {
    const result = await calibrate(["--concurrency", "1"]);
    expect(result.code).toBe(0);
    expect(result.out).toBe(
      [
        "sc-three-tier-network",
        "  case     isolation  resilience  routing  pass (hand/grader)",
        "  strong   3/3        2/2         1/1      yes/yes",
        "  partial  2/2        2/0         0/0      yes/no",
        "  weak     0/0        0/0         0/0      no/no",
        "",
        "Cases graded: 3 of 3",
        "Dimensions within ±1 point: 8/9",
        "Property agreement: 11/12",
        "Pass agreement: 2/3",
        "Cost: $0.03",
        "Within target (±1 point per dimension): no",
        "",
      ].join("\n"),
    );
  });

  it("prints the report as JSON and filters by case", async () => {
    const result = await calibrate(["--case", "strong", "--json"]);
    expect(result.code).toBe(0);
    const report = JSON.parse(result.out);
    expect(report.cases).toHaveLength(1);
    expect(report.overall).toMatchObject({ graded: 1, withinTarget: true });
  });

  it("dry-runs without the agent and rejects round flags", async () => {
    const adapter = calibrationAgent();
    const dry = await calibrate(["--dry-run"], adapter);
    expect(dry.code).toBe(0);
    expect(dry.out).toContain("would grade 3 cases, 2 at once, at most $0.50 each");
    expect(dry.out).toContain("sc-three-tier-network/partial");
    expect(adapter.calls).toHaveLength(0);
    const bad = await calibrate(["--submission", "answer.json"]);
    expect(bad).toMatchObject({ code: 2, err: expect.stringContaining("does not apply") });
    const none = await calibrate(["--scenario", "sc-other"]);
    expect(none).toMatchObject({ code: 2, err: expect.stringContaining("add calibration/") });
    const round = await rig(["grade", rigDir, "--scenario", SCENARIO, "--case", "x"], { cwd });
    expect(round).toMatchObject({ code: 2 });
    const neither = await rig(["grade", rigDir], { cwd });
    expect(neither.err).toContain("needs --scenario and --submission");
  });
});

describe("gradeSummaryLine", () => {
  it("says why a round was not graded", () => {
    expect(
      gradeSummaryLine(SCENARIO, 2, { ok: false, error: { code: "agent_failed", message: "x" } }),
    ).toBe("Not graded: x");
  });
});
