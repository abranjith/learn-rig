import type { GradeResult } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ArenaConflictError,
  createArenaRepository,
  createJobRepository,
  readProgressEvents,
} from "../../src/index.js";
import { type PaperDatabase, paperDatabase } from "../support/paper.js";

const SCENARIO = "sc-three-tier-network";
const NODE = "networking-boss";
const SECTIONS = { layout: "a", routing: "b", failure: "c" };
const JOB_1 = "01JZ0000000000000000000011";
const JOB_2 = "01JZ0000000000000000000012";
const JOB_3 = "01JZ0000000000000000000013";

let paper: PaperDatabase;
let hash: string;

beforeEach(async () => {
  paper = await paperDatabase("aws-mini");
  hash = paper.db.sqlite
    .prepare("SELECT content_hash FROM idx_practice_item WHERE rig_uuid = ? AND item_id = ?")
    .pluck()
    .get(paper.rigUuid, SCENARIO) as string;
  const jobs = createJobRepository(paper.db, paper.clock);
  for (const id of [JOB_1, JOB_2, JOB_3]) {
    jobs.insertShellJob({ id, op: "grade", rigUuid: paper.rigUuid, args: {} });
  }
});
afterEach(async () => {
  await paper.close();
});

/** A valid grade for the aws-mini scenario with the given properties met. */
function gradeFor(met: readonly string[], round: 1 | 2 = 1, contentHash = hash): GradeResult {
  const dims = [
    {
      id: "isolation",
      label: "Isolation",
      props: [
        ["private-tiers", 2],
        ["public-lb", 1],
      ],
    },
    { id: "resilience", label: "Resilience", props: [["two-zones", 2]] },
    { id: "routing", label: "Routing", props: [["egress", 1]] },
  ] as const;
  const dimensions = dims.map((d) => {
    const properties = d.props.map(([id, points]) => ({
      id,
      text: `${id} text`,
      points,
      met: met.includes(id),
      carried: false,
      evidence: [],
    }));
    const score = properties.filter((p) => p.met).reduce((s, p) => s + p.points, 0);
    return {
      id: d.id,
      label: d.label,
      score,
      maxScore: properties.reduce((s, p) => s + p.points, 0),
      properties,
    };
  });
  const score = dimensions.reduce((s, d) => s + d.score, 0);
  return {
    version: 1,
    scenario: { id: SCENARIO, contentHash },
    round,
    dimensions,
    score,
    maxScore: 6,
    passPoints: 4,
    passed: score >= 4,
    summary: "s",
    gaps: [],
    followUps: round === 1 ? [{ n: 1, question: "q?", properties: ["public-lb"] }] : [],
    grader: { opVersion: "1.0.0", agent: "claude-code", agentVersion: "2", model: "agent-default" },
  };
}

function setup() {
  const repo = createArenaRepository(paper.db, paper.clock);
  const submit = () =>
    repo.createSubmission({
      rigUuid: paper.rigUuid,
      scenarioItemId: SCENARIO,
      nodeId: NODE,
      contentHash: hash,
      sections: SECTIONS,
    });
  return { repo, submit };
}

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (cause) {
    if (cause instanceof ArenaConflictError) return cause.code;
    throw cause;
  }
  return undefined;
};

const graded = () =>
  readProgressEvents(paper.db).events.filter((event) => event.type === "scenario_graded");

describe("the arena repository", () => {
  it("creates an attempt with a pending round 1 and refuses a second while grading", () => {
    const { repo, submit } = setup();
    const attempt = submit();
    expect(attempt).toMatchObject({ scenarioItemId: SCENARIO, nodeId: NODE, finishedAt: null });
    expect(attempt.rounds).toMatchObject([
      { roundNo: 1, status: "pending", answer: { sections: SECTIONS } },
    ]);
    expect(code(submit)).toBe("grading_in_progress");
    const round = attempt.rounds[0];
    if (round === undefined) throw new Error("no round");
    expect(repo.markGrading(round.id, JOB_1)).toBe(true);
    expect(repo.markGrading(round.id, JOB_1)).toBe(false);
    expect(code(submit)).toBe("grading_in_progress");
    expect(repo.roundsGrading()).toEqual([
      {
        roundId: round.id,
        submissionId: attempt.id,
        rigUuid: paper.rigUuid,
        roundNo: 1,
        status: "grading",
        jobId: JOB_1,
      },
    ]);
    repo.storeGrade(round.id, gradeFor(["private-tiers"]));
    expect(submit().rounds).toHaveLength(1);
  });

  it("stores a grade and exactly one ledger event, idempotently", () => {
    const { repo, submit } = setup();
    const round = submit().rounds[0];
    if (round === undefined) throw new Error("no round");
    repo.markGrading(round.id, JOB_1);
    const first = repo.storeGrade(round.id, gradeFor(["private-tiers", "two-zones"]));
    expect(first).toMatchObject({
      status: "graded",
      round: { status: "graded", score: 4, maxScore: 6, isPassed: true, failure: null },
    });
    const again = repo.storeGrade(round.id, gradeFor([]));
    expect(again).toMatchObject({ status: "graded", round: { score: 4 } });
    if (first.status !== "graded" || again.status !== "graded") throw new Error("not graded");
    expect(again.eventId).toBe(first.eventId);
    expect(graded()).toEqual([
      expect.objectContaining({
        id: first.eventId,
        nodeId: NODE,
        itemId: SCENARIO,
        contentHash: hash,
        localDay: "2026-12-16",
        data: {
          submission_id: round.submissionId,
          round_no: 1,
          score: 4,
          max_score: 6,
          passed: true,
        },
      }),
    ]);
    const row = paper.db.sqlite
      .prepare(
        "SELECT agent, agent_version, model, grader_op_version FROM scenario_round WHERE id = ?",
      )
      .get(round.id);
    expect(row).toEqual({
      agent: "claude-code",
      agent_version: "2",
      model: "agent-default",
      grader_op_version: "1.0.0",
    });
  });

  it("rolls the round back when the ledger insert fails", () => {
    const { repo, submit } = setup();
    const round = submit().rounds[0];
    if (round === undefined) throw new Error("no round");
    repo.markGrading(round.id, JOB_1);
    paper.db.sqlite.exec(
      "CREATE TRIGGER fail_event BEFORE INSERT ON progress_event BEGIN SELECT RAISE(ABORT, 'boom'); END",
    );
    expect(() => repo.storeGrade(round.id, gradeFor(["private-tiers"]))).toThrow("boom");
    expect(repo.getSubmission(round.submissionId)?.rounds[0]).toMatchObject({
      status: "grading",
      grade: null,
    });
    paper.db.sqlite.exec("DROP TRIGGER fail_event");
  });

  it.each([
    ["another scenario version", () => gradeFor([], 1, `sha256:${"9".repeat(64)}`)],
    [
      "another scenario",
      () => ({ ...gradeFor([]), scenario: { id: "sc-other-scenario", contentHash: hash } }),
    ],
    ["another round", () => gradeFor([], 2)],
    ["a bad shape", () => ({ nope: true })],
  ])("fails the round with invalid_output for %s", (_name, result) => {
    const { repo, submit } = setup();
    const round = submit().rounds[0];
    if (round === undefined) throw new Error("no round");
    repo.markGrading(round.id, JOB_1);
    expect(repo.storeGrade(round.id, result())).toMatchObject({
      status: "failed",
      round: { status: "failed", failure: { code: "invalid_output" } },
    });
    expect(graded()).toEqual([]);
  });

  it("retries only a failed round, and fails only an ungraded one", () => {
    const { repo, submit } = setup();
    const round = submit().rounds[0];
    if (round === undefined) throw new Error("no round");
    expect(code(() => repo.retryRound(round.id))).toBe("not_failed");
    repo.markGrading(round.id, JOB_1);
    expect(
      repo.failRound(round.id, { code: "usage_limited", message: "limit", resetsAt: "later" }),
    ).toBe(true);
    expect(repo.getSubmission(round.submissionId)?.rounds[0]).toMatchObject({
      status: "failed",
      failure: { code: "usage_limited", resetsAt: "later" },
    });
    expect(repo.retryRound(round.id)).toMatchObject({
      status: "pending",
      jobId: null,
      failure: null,
    });
    expect(code(() => repo.retryRound(round.id))).toBe("not_failed");
    expect(repo.markGrading(round.id, JOB_2)).toBe(true);
    repo.storeGrade(round.id, gradeFor([]));
    expect(repo.failRound(round.id, { code: "interrupted", message: "x" })).toBe(false);
    expect(code(() => repo.retryRound(round.id))).toBe("not_failed");
    expect(code(() => repo.retryRound(999))).toBe("not_found");
  });

  it("adds a follow-up round only while the attempt awaits one", () => {
    const { repo, submit } = setup();
    const attempt = submit();
    const round = attempt.rounds[0];
    if (round === undefined) throw new Error("no round");
    const answers = [{ question: 1, text: "the load balancer" }];
    expect(code(() => repo.addFollowUp(attempt.id, answers))).toBe("grading_in_progress");
    repo.markGrading(round.id, JOB_1);
    repo.storeGrade(round.id, gradeFor(["private-tiers"]));
    const second = repo.addFollowUp(attempt.id, answers);
    expect(second).toMatchObject({ roundNo: 2, status: "pending", answer: { answers } });
    repo.markGrading(second.id, JOB_2);
    repo.storeGrade(second.id, gradeFor(["private-tiers", "public-lb", "two-zones"], 2));
    expect(code(() => repo.addFollowUp(attempt.id, answers))).toBe("not_awaiting_followup");
    expect(() => repo.addFollowUp(attempt.id, [])).toThrow();
    expect(graded().map((event) => event.data)).toMatchObject([
      { round_no: 1, passed: false },
      { round_no: 2, passed: true },
    ]);
  });

  it("finishes an attempt only from awaiting_followup", () => {
    const { repo, submit } = setup();
    const attempt = submit();
    const round = attempt.rounds[0];
    if (round === undefined) throw new Error("no round");
    expect(code(() => repo.finishAttempt(attempt.id))).toBe("not_awaiting_followup");
    repo.markGrading(round.id, JOB_1);
    repo.storeGrade(round.id, gradeFor([]));
    paper.time.now += 1000;
    expect(repo.finishAttempt(attempt.id).finishedAt?.getTime()).toBe(paper.time.now);
    expect(code(() => repo.finishAttempt(attempt.id))).toBe("not_awaiting_followup");
    expect(code(() => repo.addFollowUp(attempt.id, [{ question: 1, text: "x" }]))).toBe(
      "not_awaiting_followup",
    );
    expect(code(() => repo.finishAttempt(404))).toBe("not_found");
  });

  it("lists attempts oldest first, by scenario ids", () => {
    const { repo, submit } = setup();
    const first = submit();
    const round = first.rounds[0];
    if (round === undefined) throw new Error("no round");
    repo.markGrading(round.id, JOB_1);
    repo.storeGrade(round.id, gradeFor([]));
    paper.time.now += 1;
    const second = submit();
    expect(repo.listAttempts(paper.rigUuid, [SCENARIO]).map((a) => a.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(repo.listAttempts(paper.rigUuid, ["sc-other"])).toEqual([]);
    expect(repo.listAttempts(paper.rigUuid, [])).toEqual([]);
    expect(repo.getSubmission(first.id)?.rounds[0]?.grade?.score).toBe(0);
  });

  it("enforces the new CHECK constraints", () => {
    const { repo, submit } = setup();
    const attempt = submit();
    const round = attempt.rounds[0];
    if (round === undefined) throw new Error("no round");
    expect(() =>
      paper.db.sqlite
        .prepare("UPDATE scenario_submission SET finished_at = created_at - 1 WHERE id = ?")
        .run(attempt.id),
    ).toThrow(/CHECK/);
    expect(() =>
      paper.db.sqlite
        .prepare(`UPDATE scenario_round SET failure = '{"code":"x"}' WHERE id = ?`)
        .run(round.id),
    ).toThrow(/CHECK/);
    repo.markGrading(round.id, JOB_1);
    repo.storeGrade(round.id, gradeFor([]));
    expect(() =>
      paper.db.sqlite
        .prepare(`UPDATE scenario_round SET failure = '{"code":"x"}' WHERE id = ?`)
        .run(round.id),
    ).toThrow(/CHECK/);
  });
});
