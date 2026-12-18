import type { GradeResult } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import {
  attemptScore,
  attemptState,
  filterGrade,
  type RoundSummary,
  revealFor,
  scenarioStatus,
} from "../../src/index.js";

const round = (
  roundNo: number,
  status: RoundSummary["status"],
  isPassed: boolean | null = null,
  score: number | null = null,
): RoundSummary => ({ roundNo, status, isPassed, score, maxScore: score === null ? null : 6 });

describe("attemptState", () => {
  it.each([
    { rounds: [round(1, "pending")], finished: null, state: "grading" },
    { rounds: [round(1, "grading")], finished: null, state: "grading" },
    {
      rounds: [round(1, "graded", false, 2), round(2, "pending")],
      finished: null,
      state: "grading",
    },
    { rounds: [round(1, "failed")], finished: null, state: "failed" },
    { rounds: [round(1, "graded", false, 2), round(2, "failed")], finished: null, state: "failed" },
    { rounds: [round(1, "graded", false, 2)], finished: null, state: "awaiting_followup" },
    { rounds: [round(1, "graded", false, 2)], finished: 5, state: "final" },
    {
      rounds: [round(1, "graded", false, 2), round(2, "graded", true, 5)],
      finished: null,
      state: "final",
    },
  ] as const)(
    "$state for $rounds.length rounds, finished $finished",
    ({ rounds, finished, state }) => {
      expect(attemptState(rounds, finished)).toBe(state);
    },
  );

  it("scores the attempt from its last graded round", () => {
    expect(attemptScore([round(1, "graded", false, 2), round(2, "graded", true, 5)])).toEqual({
      score: 5,
      maxScore: 6,
      passed: true,
    });
    expect(attemptScore([round(1, "graded", false, 2), round(2, "failed")])).toMatchObject({
      score: 2,
    });
    expect(attemptScore([round(1, "pending")])).toBeUndefined();
  });
});

describe("scenarioStatus", () => {
  const attempt = (rounds: RoundSummary[], finishedAt: number | null = null) => ({
    rounds,
    finishedAt,
  });

  it("orders grading › passed › in_progress › not_passed › new", () => {
    const passed = attempt([round(1, "graded", true, 5)], 1);
    const notPassed = attempt([round(1, "graded", false, 2)], 1);
    const waiting = attempt([round(1, "graded", false, 2)]);
    const grading = attempt([round(1, "grading")]);
    const failed = attempt([round(1, "failed")]);
    expect(scenarioStatus([])).toBe("new");
    expect(scenarioStatus([notPassed])).toBe("not_passed");
    expect(scenarioStatus([notPassed, waiting])).toBe("in_progress");
    expect(scenarioStatus([notPassed, failed])).toBe("in_progress");
    expect(scenarioStatus([passed, waiting])).toBe("passed");
    expect(scenarioStatus([passed, grading])).toBe("grading");
  });

  it("reveals once any attempt is final", () => {
    expect(revealFor([attempt([round(1, "graded", false, 2)])])).toBe(false);
    expect(revealFor([attempt([round(1, "graded", false, 2)], 1)])).toBe(true);
    expect(revealFor([attempt([round(1, "graded", false, 2), round(2, "graded", false, 3)])])).toBe(
      true,
    );
  });
});

describe("filterGrade", () => {
  const grade = {
    version: 1,
    scenario: { id: "sc", contentHash: `sha256:${"0".repeat(64)}` },
    round: 1,
    dimensions: [
      {
        id: "d",
        label: "D",
        score: 2,
        maxScore: 3,
        properties: [
          { id: "p1", text: "met text", points: 2, met: true, carried: false, evidence: [] },
          { id: "p2", text: "missed text", points: 1, met: false, carried: false, evidence: [] },
        ],
      },
    ],
    score: 2,
    maxScore: 3,
    passPoints: 2,
    passed: true,
    summary: "s",
    gaps: [{ section: "a", properties: ["p2"], text: "gap" }],
    followUps: [{ n: 1, question: "q?", properties: ["p2"] }],
    grader: { opVersion: "1.0.0", agent: "a", agentVersion: "1", model: "m" },
  } satisfies GradeResult;

  it("hides missed property texts until revealed, keeping everything else", () => {
    const hidden = filterGrade(grade, false);
    expect(hidden.dimensions[0]?.properties.map((p) => p.text)).toEqual(["met text", null]);
    expect(hidden).toMatchObject({
      score: 2,
      summary: "s",
      gaps: grade.gaps,
      followUps: grade.followUps,
    });
    expect(filterGrade(grade, true).dimensions[0]?.properties[1]?.text).toBe("missed text");
    expect(grade.dimensions[0]?.properties[1]?.text).toBe("missed text");
  });
});
