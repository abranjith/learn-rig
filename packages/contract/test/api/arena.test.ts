import { describe, expect, it } from "vitest";
import {
  arenaSchema,
  filteredGradeSchema,
  followUpRequestSchema,
  type GradeResult,
  roundParamsSchema,
  scenarioParamsSchema,
  submissionParamsSchema,
  submissionSchema,
  submitAnswerRequestSchema,
} from "../../src/index.js";

const HASH = `sha256:${"a".repeat(64)}`;

function grade(): GradeResult {
  return {
    version: 1,
    scenario: { id: "sc-one", contentHash: HASH },
    round: 1,
    dimensions: [
      {
        id: "isolation",
        label: "Isolation",
        score: 2,
        maxScore: 3,
        properties: [
          { id: "a", text: "A", points: 2, met: true, carried: false, evidence: [] },
          { id: "b", text: "B", points: 1, met: false, carried: false, evidence: [] },
        ],
      },
    ],
    score: 2,
    maxScore: 3,
    passPoints: 2,
    passed: true,
    summary: "s",
    gaps: [],
    followUps: [{ n: 1, question: "q?", properties: ["b"] }],
    grader: { opVersion: "1.0.0", agent: "claude-code", agentVersion: "2", model: "m" },
  };
}

describe("arena API schemas", () => {
  it("accepts a filtered grade whose missed property text is hidden", () => {
    const filtered = structuredClone(grade()) as unknown as {
      dimensions: { properties: { text: string | null }[] }[];
    };
    const missed = filtered.dimensions[0]?.properties[1];
    if (missed) missed.text = null;
    expect(filteredGradeSchema.parse(filtered).dimensions[0]?.properties[1]?.text).toBeNull();
    expect(filteredGradeSchema.safeParse({ ...grade(), version: 2 }).success).toBe(false);
  });

  it("validates a submission with each kind of round answer", () => {
    const round = {
      status: "graded",
      jobId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      grade: grade(),
      firstPass: true,
      submittedAt: 1,
      gradedAt: 2,
    };
    const submission = {
      id: 1,
      scenarioId: "sc-one",
      nodeId: "boss",
      state: "final",
      current: true,
      createdAt: 1,
      finishedAt: null,
      rounds: [
        { ...round, roundNo: 1, answer: { sections: { layout: "x" } } },
        {
          ...round,
          roundNo: 2,
          answer: { answers: [{ question: 1, text: "y" }] },
          grade: { ...grade(), round: 2, followUps: [] },
        },
      ],
      reference: "one valid design",
    };
    expect(submissionSchema.parse(submission).rounds).toHaveLength(2);
    expect(submissionSchema.safeParse({ ...submission, state: "done" }).success).toBe(false);
  });

  it("validates the arena list", () => {
    const arena = {
      mentor: { name: "Ada", voice: "warm" },
      boss: { flavor: "review" },
      tracks: [
        {
          trackId: "net",
          title: "Networking",
          boss: { nodeId: "net-boss", title: "Review", mastery: "applied" },
          scenarios: [
            {
              id: "sc-one",
              title: "One",
              maxScore: 6,
              passPoints: 4,
              status: "passed",
              best: { score: 5, maxScore: 6 },
              attempts: 2,
            },
          ],
        },
      ],
      counts: { bosses: 1, passed: 1 },
    };
    expect(arenaSchema.parse(arena).counts.passed).toBe(1);
    expect(
      arenaSchema.safeParse({
        ...arena,
        tracks: [{ ...arena.tracks[0], boss: { nodeId: "x", title: "y", mastery: "mastered" } }],
      }).success,
    ).toBe(false);
  });

  it("checks answer requests with the grade-file limits", () => {
    expect(submitAnswerRequestSchema.safeParse({ sections: { layout: "x" } }).success).toBe(true);
    expect(submitAnswerRequestSchema.safeParse({ sections: { layout: " " } }).success).toBe(false);
    expect(
      submitAnswerRequestSchema.safeParse({ sections: { layout: "x" }, extra: 1 }).success,
    ).toBe(false);
    expect(followUpRequestSchema.safeParse({ answers: [{ question: 1, text: "a" }] }).success).toBe(
      true,
    );
    expect(
      followUpRequestSchema.safeParse({
        answers: [
          { question: 1, text: "a" },
          { question: 1, text: "b" },
        ],
      }).success,
    ).toBe(false);
    expect(followUpRequestSchema.safeParse({ answers: [{ question: 4, text: "a" }] }).success).toBe(
      false,
    );
  });

  it("parses route params", () => {
    expect(scenarioParamsSchema.parse({ rig: "aws-mini", id: "sc-one" })).toEqual({
      rig: "aws-mini",
      id: "sc-one",
    });
    expect(submissionParamsSchema.parse({ rig: "aws-mini", id: "12" }).id).toBe(12);
    expect(submissionParamsSchema.safeParse({ rig: "aws-mini", id: "0" }).success).toBe(false);
    expect(submissionParamsSchema.safeParse({ rig: "aws-mini", id: "x" }).success).toBe(false);
    expect(roundParamsSchema.parse({ rig: "aws-mini", id: "1", round: "2" }).round).toBe(2);
    expect(roundParamsSchema.safeParse({ rig: "aws-mini", id: "1", round: "3" }).success).toBe(
      false,
    );
  });
});
