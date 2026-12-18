import { describe, expect, it } from "vitest";
import {
  buildGradeResult,
  checkGrade,
  followUpAnswersSchema,
  type GradeAgentOutput,
  type GradeResult,
  gradeArgsSchema,
  gradeFollowUpFileSchema,
  gradeOutcomeSchema,
  gradeResultSchema,
  gradeSubmissionFileSchema,
  normalizeQuote,
  openProperties,
  quoteFound,
  rubricPropertyIds,
  type ScenarioPayload,
  scenarioPayloadSchema,
  scoreGrade,
} from "../../src/index.js";

/** The `aws-mini` boss scenario (fixtures/rigs/aws-mini/nodes/networking-boss/practice.yaml). */
export const SCENARIO: ScenarioPayload = scenarioPayloadSchema.parse({
  title: "A three-tier network",
  prompt: "Design it.",
  template: [
    { id: "layout", label: "Network layout", guidance: "Ranges and zones." },
    { id: "routing", label: "Routing", guidance: "Route tables." },
    { id: "failure", label: "Failure modes", guidance: "Zone loss." },
  ],
  rubric: {
    dimensions: [
      {
        id: "isolation",
        label: "Isolation",
        properties: [
          { id: "private-tiers", text: "App and data tiers are private.", points: 2 },
          { id: "public-lb", text: "Only the load balancer is public.", points: 1 },
        ],
      },
      {
        id: "resilience",
        label: "Resilience",
        properties: [{ id: "two-zones", text: "Every tier spans two zones.", points: 2 }],
      },
      {
        id: "routing",
        label: "Routing",
        properties: [{ id: "egress", text: "Private tiers have an outbound path.", points: 1 }],
      },
    ],
    passPoints: 4,
  },
  reference: "One valid design.",
});

export const SECTIONS = {
  layout: "Servers and the database live in private subnets; only the load balancer is public.",
  routing: "Private route tables send outbound traffic through a NAT gateway.",
  failure: "",
};

const HASH = `sha256:${"a".repeat(64)}`;
const GRADER = { opVersion: "1.0.0", agent: "claude-code", agentVersion: "2.1.327", model: "m" };

function output(overrides: Partial<GradeAgentOutput> = {}): GradeAgentOutput {
  return {
    properties: [
      {
        id: "private-tiers",
        met: true,
        evidence: [{ section: "layout", quote: "live in private subnets" }],
      },
      {
        id: "public-lb",
        met: true,
        evidence: [{ section: "layout", quote: "only the load balancer is public" }],
      },
      { id: "two-zones", met: false, evidence: [] },
      {
        id: "egress",
        met: true,
        evidence: [{ section: "routing", quote: "through a NAT gateway" }],
      },
    ],
    gaps: [
      { section: "failure", properties: ["two-zones"], text: "Say what happens on zone loss." },
    ],
    summary: "A sound start. What fails first?",
    followUps: [
      { question: "How many zones?", properties: ["two-zones"] },
      { question: "What if one zone fails?", section: "failure", properties: ["two-zones"] },
    ],
    ...overrides,
  };
}

function codes(input: Parameters<typeof checkGrade>[0]) {
  return checkGrade(input).map((d) => d.code);
}

function round1(): GradeResult {
  return buildGradeResult({
    scenarioId: "sc-three-tier-network",
    contentHash: HASH,
    scenario: SCENARIO,
    round: 1,
    output: output(),
    grader: GRADER,
  });
}

describe("quoteFound", () => {
  it("matches across typographic quotes, whitespace, new lines and case", () => {
    expect(quoteFound("it’s a “private”  subnet", 'IT\'S A "PRIVATE"\nsubnet here')).toBe(true);
    expect(quoteFound("a—b and c", "x a-b and c y")).toBe(true);
  });

  it("refuses quotes shorter than 8 characters and text that is not there", () => {
    expect(quoteFound("private", "private subnets")).toBe(false);
    expect(quoteFound("public subnets", "private subnets")).toBe(false);
    expect(quoteFound("        ", "        ")).toBe(false);
  });

  it("normalizes to one spaced, trimmed, lower-case string", () => {
    expect(normalizeQuote("  A\t\tB\r\nC  ")).toBe("a b c");
  });
});

describe("scoreGrade", () => {
  const verdicts = (met: string[]) =>
    new Map(
      rubricPropertyIds(SCENARIO.rubric).map((id) => [id, { met: met.includes(id), evidence: [] }]),
    );

  it.each([
    ["all met", ["private-tiers", "public-lb", "two-zones", "egress"], 6, true],
    ["exactly the pass mark", ["private-tiers", "two-zones"], 4, true],
    ["below the pass mark", ["private-tiers", "egress"], 3, false],
    ["nothing", [], 0, false],
  ])("%s", (_name, met, score, passed) => {
    const result = scoreGrade(SCENARIO.rubric, verdicts(met as string[]));
    expect(result.score).toBe(score);
    expect(result.maxScore).toBe(6);
    expect(result.passed).toBe(passed);
    expect(result.dimensions.map((d) => d.maxScore)).toEqual([3, 2, 1]);
  });

  it("counts a property without a verdict as missed, and keeps carried marks", () => {
    const result = scoreGrade(
      SCENARIO.rubric,
      new Map([["two-zones", { met: true, evidence: [], carried: true }]]),
    );
    expect(result.score).toBe(2);
    expect(result.dimensions[1]?.properties[0]).toMatchObject({ met: true, carried: true });
    expect(result.dimensions[0]?.properties[0]?.met).toBe(false);
  });
});

describe("checkGrade", () => {
  const base = { scenario: SCENARIO, round: 1 as const, sections: SECTIONS };

  it("accepts a valid round 1", () => {
    expect(checkGrade({ ...base, output: output() })).toEqual([]);
  });

  it("requires every property exactly once in round 1", () => {
    const all = output().properties;
    const rest = all.slice(1);
    expect(codes({ ...base, output: output({ properties: rest }) })).toEqual([
      "grade.property.missing",
    ]);
    expect(
      codes({ ...base, output: output({ properties: [...all, ...all.slice(0, 1)] }) }),
    ).toEqual(["grade.property.duplicate"]);
    expect(
      codes({
        ...base,
        output: output({
          properties: [...output().properties, { id: "nope", met: false, evidence: [] }],
        }),
      }),
    ).toEqual(["grade.property.unknown"]);
  });

  it("requires evidence for a met property, found in the named section", () => {
    const properties = output().properties.map((p) =>
      p.id === "egress" ? { ...p, evidence: [] } : p,
    );
    expect(codes({ ...base, output: output({ properties }) })).toEqual(["grade.evidence.missing"]);

    const invented = output().properties.map((p) =>
      p.id === "egress"
        ? { ...p, evidence: [{ section: "layout", quote: "a NAT gateway per zone" }] }
        : p,
    );
    const diagnostics = checkGrade({ ...base, output: output({ properties: invented }) });
    expect(diagnostics.map((d) => d.code)).toEqual(["grade.evidence.notFound"]);
    expect(diagnostics[0]?.field).toBe("properties[3].evidence[0].quote");
    expect(diagnostics[0]?.message).not.toContain("NAT gateway per zone");
  });

  it("checks where each quote points", () => {
    const withTarget = (evidence: GradeAgentOutput["properties"][number]["evidence"]) =>
      output().properties.map((p) => (p.id === "egress" ? { ...p, evidence } : p));
    expect(
      codes({
        ...base,
        output: output({ properties: withTarget([{ quote: "through a NAT gateway" }]) }),
      }),
    ).toEqual(["grade.evidence.target"]);
    expect(
      codes({
        ...base,
        output: output({
          properties: withTarget([
            { section: "routing", followUp: 1, quote: "through a NAT gateway" },
          ]),
        }),
      }),
    ).toEqual(["grade.evidence.target"]);
    expect(
      codes({
        ...base,
        output: output({
          properties: withTarget([{ section: "costs", quote: "through a NAT gateway" }]),
        }),
      }),
    ).toEqual(["grade.evidence.target"]);
    expect(
      codes({
        ...base,
        output: output({
          properties: withTarget([{ followUp: 1, quote: "through a NAT gateway" }]),
        }),
      }),
    ).toEqual(["grade.evidence.target"]);
  });

  it("checks gaps and follow-up questions", () => {
    expect(
      codes({
        ...base,
        output: output({ gaps: [{ section: "costs", properties: ["nope"], text: "x" }] }),
      }),
    ).toEqual(["grade.gap.section", "grade.gap.property"]);
    expect(
      codes({ ...base, output: output({ followUps: output().followUps.slice(0, 1) }) }),
    ).toEqual(["grade.followUps.count"]);
    expect(
      codes({
        ...base,
        output: output({
          followUps: [
            { question: "Why NAT?", properties: ["egress"] },
            { question: "Which?", section: "costs", properties: ["nope"] },
          ],
        }),
      }),
    ).toEqual(["grade.followUps.target", "grade.followUps.target", "grade.followUps.target"]);
  });

  it("lets follow-ups probe any property when nothing was missed", () => {
    const allMet = output().properties.map((p) =>
      p.id === "two-zones"
        ? { ...p, met: true, evidence: [{ section: "layout", quote: "live in private subnets" }] }
        : p,
    );
    const followUps = [
      { question: "Trade-offs?", properties: ["egress"] },
      { question: "Costs?", properties: ["public-lb"] },
    ];
    expect(codes({ ...base, output: output({ properties: allMet, followUps }) })).toEqual([]);
  });

  it("rejects a blank summary", () => {
    expect(codes({ ...base, output: output({ summary: "   " }) })).toEqual(["grade.summary.empty"]);
  });

  describe("round 2", () => {
    const answers = [{ question: 1, text: "Each tier runs in two Availability Zones." }];
    const r2 = { ...base, round: 2 as const, round1: round1(), answers };
    const zones = {
      id: "two-zones",
      met: true,
      evidence: [{ followUp: 1, quote: "runs in two Availability Zones" }],
    };

    it("judges only the properties round 1 missed, with follow-up quotes", () => {
      expect(openProperties(SCENARIO, 2, round1())).toEqual(["two-zones"]);
      expect(
        codes({ ...r2, output: output({ properties: [zones], gaps: [], followUps: [] }) }),
      ).toEqual([]);
    });

    it("refuses re-judging a carried property, missing open ones and follow-up questions", () => {
      expect(
        codes({
          ...r2,
          output: output({
            properties: [zones, { id: "egress", met: false, evidence: [] }],
            followUps: [],
          }),
        }),
      ).toEqual(["grade.property.carried"]);
      expect(codes({ ...r2, output: output({ properties: [], followUps: [] }) })).toEqual([
        "grade.property.missing",
      ]);
      expect(codes({ ...r2, output: output({ properties: [zones] }) })).toEqual([
        "grade.followUps.count",
      ]);
    });

    it("refuses a quote from an unanswered follow-up", () => {
      const property = {
        ...zones,
        evidence: [{ followUp: 2, quote: "runs in two Availability Zones" }],
      };
      expect(codes({ ...r2, output: output({ properties: [property], followUps: [] }) })).toEqual([
        "grade.evidence.target",
      ]);
    });
  });
});

describe("buildGradeResult", () => {
  it("scores round 1 from the scenario and numbers the follow-ups", () => {
    const result = round1();
    expect(gradeResultSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({ score: 4, maxScore: 6, passPoints: 4, passed: true, round: 1 });
    expect(result.followUps.map((f) => f.n)).toEqual([1, 2]);
    expect(result.dimensions[0]?.properties[0]?.text).toBe("App and data tiers are private.");
  });

  it("carries round-1 met properties into round 2 and can turn a fail into a pass", () => {
    const failing = buildGradeResult({
      scenarioId: "sc",
      contentHash: HASH,
      scenario: SCENARIO,
      round: 1,
      output: output({
        properties: output().properties.map((p) =>
          p.id === "private-tiers" ? { ...p, met: false, evidence: [] } : p,
        ),
      }),
      grader: GRADER,
    });
    expect(failing.passed).toBe(false);
    const second = buildGradeResult({
      scenarioId: "sc",
      contentHash: HASH,
      scenario: SCENARIO,
      round: 2,
      round1: failing,
      output: output({
        properties: [
          { id: "private-tiers", met: true, evidence: [{ followUp: 1, quote: "private subnets" }] },
          { id: "two-zones", met: true, evidence: [{ followUp: 1, quote: "two zones each" }] },
          // A carried property in the output is ignored here (the gate refuses it first).
          { id: "egress", met: false, evidence: [] },
        ],
        followUps: [],
      }),
      grader: GRADER,
    });
    expect(second).toMatchObject({ score: 6, passed: true, followUps: [] });
    const egress = second.dimensions[2]?.properties[0];
    expect(egress).toMatchObject({ met: true, carried: true });
    expect(gradeResultSchema.safeParse(second).success).toBe(true);
  });
});

describe("grade schemas", () => {
  it("rejects a tampered score, a wrong passed flag and round-2 follow-ups", () => {
    const good = round1();
    expect(gradeResultSchema.safeParse({ ...good, score: 5 }).success).toBe(false);
    expect(gradeResultSchema.safeParse({ ...good, passed: false }).success).toBe(false);
    const dims = structuredClone(good.dimensions);
    const first = dims[0];
    if (first) first.score = 1;
    expect(gradeResultSchema.safeParse({ ...good, dimensions: dims }).success).toBe(false);
    expect(gradeResultSchema.safeParse({ ...good, round: 2 }).success).toBe(false);
    expect(gradeResultSchema.safeParse({ ...good, round: 2, followUps: [] }).success).toBe(true);
  });

  it("limits answers and refuses an all-blank answer", () => {
    expect(gradeSubmissionFileSchema.safeParse({ sections: SECTIONS }).success).toBe(true);
    expect(gradeSubmissionFileSchema.safeParse({ sections: { a: " ", b: "" } }).success).toBe(
      false,
    );
    expect(gradeSubmissionFileSchema.safeParse({ sections: { a: "x".repeat(6001) } }).success).toBe(
      false,
    );
    const big = Object.fromEntries(["a", "b", "c", "d"].map((k) => [k, "x".repeat(5500)]));
    expect(gradeSubmissionFileSchema.safeParse({ sections: big }).success).toBe(false);
    expect(gradeSubmissionFileSchema.safeParse({ sections: SECTIONS, extra: 1 }).success).toBe(
      false,
    );
  });

  it("checks follow-up answers", () => {
    expect(followUpAnswersSchema.safeParse([{ question: 1, text: "x" }]).success).toBe(true);
    expect(followUpAnswersSchema.safeParse([]).success).toBe(false);
    expect(followUpAnswersSchema.safeParse([{ question: 4, text: "x" }]).success).toBe(false);
    expect(
      followUpAnswersSchema.safeParse([
        { question: 1, text: "x" },
        { question: 1, text: "y" },
      ]).success,
    ).toBe(false);
    expect(followUpAnswersSchema.safeParse([{ question: 1, text: "  " }]).success).toBe(false);
    expect(
      gradeFollowUpFileSchema.safeParse({ round1: round1(), answers: [{ question: 2, text: "x" }] })
        .success,
    ).toBe(true);
  });

  it("parses outcomes", () => {
    expect(gradeOutcomeSchema.parse({ ok: true, result: round1() }).ok).toBe(true);
    expect(
      gradeOutcomeSchema.parse({ ok: false, error: { code: "scenario_changed", message: "x" } }).ok,
    ).toBe(false);
    expect(
      gradeOutcomeSchema.safeParse({ ok: false, error: { code: "x", message: "y" } }).success,
    ).toBe(false);
  });

  it("parses grade args for one round and for calibration", () => {
    expect(gradeArgsSchema.parse({ scenario: "sc-a" })).toEqual({ scenario: "sc-a", round: 1 });
    expect(gradeArgsSchema.parse({ calibrate: true, case: "strong" })).toEqual({
      calibrate: true,
      case: "strong",
    });
    expect(gradeArgsSchema.safeParse({ calibrate: true, round: 2 }).success).toBe(false);
    expect(gradeArgsSchema.safeParse({ scenario: "sc-a", expectHash: "nope" }).success).toBe(false);
  });
});
