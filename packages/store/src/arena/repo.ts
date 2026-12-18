import {
  type FollowUpAnswers,
  followUpAnswersSchema,
  type GradeFailure,
  type GradeResult,
  gradeFailureSchema,
  gradeResultSchema,
} from "@learn-rig/contract";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { scenarioRound, scenarioSubmission } from "../db/schema.js";
import { appendProgressEvent } from "../ledger/append.js";
import { loadAliases } from "../progress/aliases.js";
import { attemptState, type RoundStatus } from "./state.js";

export type ArenaConflictCode =
  | "grading_in_progress"
  | "not_awaiting_followup"
  | "not_failed"
  | "not_found";

/** A write the attempt's state does not allow (the server answers 404 or 409). */
export class ArenaConflictError extends Error {
  override readonly name = "ArenaConflictError";
  readonly code: ArenaConflictCode;
  constructor(code: ArenaConflictCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface ArenaRound {
  readonly id: number;
  readonly submissionId: number;
  readonly roundNo: 1 | 2;
  readonly answer: Record<string, unknown>;
  readonly status: RoundStatus;
  readonly jobId: string | null;
  readonly grade: GradeResult | null;
  readonly score: number | null;
  readonly maxScore: number | null;
  readonly isPassed: boolean | null;
  readonly failure: GradeFailure | null;
  readonly submittedAt: Date;
  readonly gradedAt: Date | null;
}

export interface ArenaSubmission {
  readonly id: number;
  readonly rigUuid: string;
  readonly scenarioItemId: string;
  readonly nodeId: string;
  readonly contentHash: string;
  readonly createdAt: Date;
  readonly finishedAt: Date | null;
  readonly rounds: readonly ArenaRound[];
}

/** A round being graded, for the startup reconcile. */
export interface GradingRound {
  readonly roundId: number;
  readonly submissionId: number;
  readonly rigUuid: string;
  readonly roundNo: 1 | 2;
  readonly status: "pending" | "grading";
  readonly jobId: string | null;
}

type RoundRow = typeof scenarioRound.$inferSelect;
type SubmissionRow = typeof scenarioSubmission.$inferSelect;

function toRound(row: RoundRow): ArenaRound {
  const grade = row.grade === null ? null : gradeResultSchema.safeParse(row.grade);
  const failure = row.failure === null ? null : gradeFailureSchema.safeParse(row.failure);
  return {
    id: row.id,
    submissionId: row.submissionId,
    roundNo: row.roundNo === 2 ? 2 : 1,
    answer: row.answer,
    status: row.status,
    jobId: row.jobId,
    grade: grade?.success ? grade.data : null,
    score: row.score,
    maxScore: row.maxScore,
    isPassed: row.isPassed,
    failure: failure?.success ? failure.data : null,
    submittedAt: row.submittedAt,
    gradedAt: row.gradedAt,
  };
}

/**
 * Scenario attempts and their rounds (FEAT-012 TASK-006). Every write that depends on the
 * attempt's state checks it inside an immediate transaction.
 */
export function createArenaRepository(database: LearnerDatabase, clock: Clock) {
  const { db, sqlite } = database;
  const now = () => new Date(clock());

  const roundsOf = (submissionIds: readonly number[]) =>
    submissionIds.length === 0
      ? []
      : db
          .select()
          .from(scenarioRound)
          .where(inArray(scenarioRound.submissionId, [...submissionIds]))
          .orderBy(asc(scenarioRound.roundNo))
          .all()
          .map(toRound);

  const withRounds = (rows: readonly SubmissionRow[]): ArenaSubmission[] => {
    const rounds = roundsOf(rows.map((row) => row.id));
    return rows.map((row) => ({
      id: row.id,
      rigUuid: row.rigUuid,
      scenarioItemId: row.scenarioItemId,
      nodeId: row.nodeId,
      contentHash: row.scenarioContentHash,
      createdAt: row.createdAt,
      finishedAt: row.finishedAt,
      rounds: rounds.filter((round) => round.submissionId === row.id),
    }));
  };

  function getSubmission(id: number): ArenaSubmission | undefined {
    const row = db.select().from(scenarioSubmission).where(eq(scenarioSubmission.id, id)).get();
    return row === undefined ? undefined : withRounds([row])[0];
  }

  function requireSubmission(id: number): ArenaSubmission {
    const found = getSubmission(id);
    if (found === undefined) throw new ArenaConflictError("not_found", `no attempt ${id}`);
    return found;
  }

  function requireRound(id: number): RoundRow {
    const row = db.select().from(scenarioRound).where(eq(scenarioRound.id, id)).get();
    if (row === undefined) throw new ArenaConflictError("not_found", `no round ${id}`);
    return row;
  }

  /** Refuses while any round of the same rig and canonical scenario is being graded. */
  function assertNotGrading(rigUuid: string, scenarioItemId: string): void {
    const aliases = loadAliases(database, rigUuid);
    const canonical = aliases.item(rigUuid, scenarioItemId);
    const busy = sqlite
      .prepare<[string], { scenarioItemId: string }>(`
        SELECT s.scenario_item_id AS scenarioItemId
        FROM scenario_round r JOIN scenario_submission s ON s.id = r.submission_id
        WHERE s.rig_uuid = ? AND r.status IN ('pending', 'grading')
      `)
      .all(rigUuid)
      .some((row) => aliases.item(rigUuid, row.scenarioItemId) === canonical);
    if (busy) {
      throw new ArenaConflictError(
        "grading_in_progress",
        `an answer to ${scenarioItemId} is being graded`,
      );
    }
  }

  function scenarioGradedEvent(submissionId: number, roundNo: number): number | undefined {
    return sqlite
      .prepare<[number, number], { id: number }>(`
        SELECT id FROM progress_event
        WHERE type = 'scenario_graded'
          AND json_extract(data, '$.submission_id') = ? AND json_extract(data, '$.round_no') = ?
        ORDER BY id LIMIT 1
      `)
      .get(submissionId, roundNo)?.id;
  }

  return {
    getSubmission,

    /** Round 1 of a new attempt, `pending`, with its submission, in one transaction. */
    createSubmission(input: {
      rigUuid: string;
      scenarioItemId: string;
      nodeId: string;
      contentHash: string;
      sections: Readonly<Record<string, string>>;
    }): ArenaSubmission {
      const id = sqlite
        .transaction(() => {
          assertNotGrading(input.rigUuid, input.scenarioItemId);
          const at = now();
          const submission = db
            .insert(scenarioSubmission)
            .values({
              rigUuid: input.rigUuid,
              scenarioItemId: input.scenarioItemId,
              nodeId: input.nodeId,
              scenarioContentHash: input.contentHash,
              createdAt: at,
              updatedAt: at,
            })
            .returning({ id: scenarioSubmission.id })
            .get();
          db.insert(scenarioRound)
            .values({
              submissionId: submission.id,
              roundNo: 1,
              answer: { sections: { ...input.sections } },
              submittedAt: at,
              updatedAt: at,
            })
            .run();
          return submission.id;
        })
        .immediate();
      return requireSubmission(id);
    },

    /** Round 2 (`pending`): only after round 1 was graded, once, before the attempt finished. */
    addFollowUp(submissionId: number, answers: FollowUpAnswers): ArenaRound {
      const parsed = followUpAnswersSchema.parse(answers);
      const roundId = sqlite
        .transaction(() => {
          const submission = requireSubmission(submissionId);
          assertNotGrading(submission.rigUuid, submission.scenarioItemId);
          if (attemptState(submission.rounds, submission.finishedAt) !== "awaiting_followup") {
            throw new ArenaConflictError(
              "not_awaiting_followup",
              "this attempt does not wait for follow-up answers",
            );
          }
          const at = now();
          const row = db
            .insert(scenarioRound)
            .values({
              submissionId,
              roundNo: 2,
              answer: { answers: parsed },
              submittedAt: at,
              updatedAt: at,
            })
            .returning({ id: scenarioRound.id })
            .get();
          db.update(scenarioSubmission)
            .set({ updatedAt: at })
            .where(eq(scenarioSubmission.id, submissionId))
            .run();
          return row.id;
        })
        .immediate();
      return toRound(requireRound(roundId));
    },

    /** `pending` → `grading`, with the job that grades it. */
    markGrading(roundId: number, jobId: string): boolean {
      return (
        db
          .update(scenarioRound)
          .set({ status: "grading", jobId, updatedAt: now() })
          .where(and(eq(scenarioRound.id, roundId), eq(scenarioRound.status, "pending")))
          .run().changes > 0
      );
    },

    /**
     * `failed` → `pending` (the failure cleared); refused in any other state. `markGrading`
     * then attaches the new job, whose row must exist first.
     */
    retryRound(roundId: number): ArenaRound {
      sqlite
        .transaction(() => {
          const round = requireRound(roundId);
          if (round.status !== "failed") {
            throw new ArenaConflictError("not_failed", "only a failed round can be graded again");
          }
          const submission = requireSubmission(round.submissionId);
          assertNotGrading(submission.rigUuid, submission.scenarioItemId);
          db.update(scenarioRound)
            .set({ status: "pending", jobId: null, failure: null, updatedAt: now() })
            .where(eq(scenarioRound.id, roundId))
            .run();
        })
        .immediate();
      return toRound(requireRound(roundId));
    },

    /**
     * Stores a grade and appends its `scenario_graded` event in one transaction. A result that
     * does not fit the round (schema, scenario hash, round number) fails the round with
     * `invalid_output` instead. Idempotent: a graded round is left alone.
     */
    storeGrade(
      roundId: number,
      result: unknown,
    ):
      | { status: "graded"; eventId: number; round: ArenaRound }
      | { status: "failed"; round: ArenaRound } {
      return sqlite
        .transaction(() => {
          const round = requireRound(roundId);
          if (round.status === "graded") {
            const eventId = scenarioGradedEvent(round.submissionId, round.roundNo);
            if (eventId === undefined) throw new Error(`round ${roundId} has no ledger event`);
            return { status: "graded" as const, eventId, round: toRound(round) };
          }
          const submission = requireSubmission(round.submissionId);
          const parsed = gradeResultSchema.safeParse(result);
          const problem = !parsed.success
            ? "the grade does not fit the grade schema"
            : parsed.data.scenario.id !== submission.scenarioItemId
              ? "the grade is for another scenario"
              : parsed.data.scenario.contentHash !== submission.contentHash
                ? "the grade is for another version of the scenario"
                : parsed.data.round !== round.roundNo
                  ? "the grade is for another round"
                  : undefined;
          if (problem !== undefined || !parsed.success) {
            db.update(scenarioRound)
              .set({
                status: "failed",
                failure: { code: "invalid_output", message: problem ?? "invalid grade" },
                updatedAt: now(),
              })
              .where(eq(scenarioRound.id, roundId))
              .run();
            return { status: "failed" as const, round: toRound(requireRound(roundId)) };
          }
          const grade = parsed.data;
          const at = clock();
          db.update(scenarioRound)
            .set({
              status: "graded",
              grade: grade as unknown as Record<string, unknown>,
              score: grade.score,
              maxScore: grade.maxScore,
              isPassed: grade.passed,
              graderOpVersion: grade.grader.opVersion,
              agent: grade.grader.agent,
              agentVersion: grade.grader.agentVersion,
              model: grade.grader.model,
              failure: null,
              gradedAt: new Date(at),
              updatedAt: new Date(at),
            })
            .where(eq(scenarioRound.id, roundId))
            .run();
          const eventId = appendProgressEvent(
            database,
            {
              type: "scenario_graded",
              rigUuid: submission.rigUuid,
              nodeId: submission.nodeId,
              itemId: submission.scenarioItemId,
              contentHash: submission.contentHash,
              data: {
                submission_id: submission.id,
                round_no: round.roundNo,
                score: grade.score,
                max_score: grade.maxScore,
                passed: grade.passed,
              },
            },
            () => at,
          );
          return { status: "graded" as const, eventId, round: toRound(requireRound(roundId)) };
        })
        .immediate();
    },

    /** Fails a round that is not graded, with why. */
    failRound(roundId: number, failure: GradeFailure): boolean {
      const parsed = gradeFailureSchema.parse(failure);
      return (
        db
          .update(scenarioRound)
          .set({ status: "failed", failure: parsed, updatedAt: now() })
          .where(
            and(
              eq(scenarioRound.id, roundId),
              inArray(scenarioRound.status, ["pending", "grading"]),
            ),
          )
          .run().changes > 0
      );
    },

    /** Ends an attempt after round 1 without a follow-up round. */
    finishAttempt(submissionId: number): ArenaSubmission {
      sqlite
        .transaction(() => {
          const submission = requireSubmission(submissionId);
          if (attemptState(submission.rounds, submission.finishedAt) !== "awaiting_followup") {
            throw new ArenaConflictError(
              "not_awaiting_followup",
              "only an attempt waiting for follow-up answers can be finished",
            );
          }
          const at = now();
          db.update(scenarioSubmission)
            .set({ finishedAt: at, updatedAt: at })
            .where(eq(scenarioSubmission.id, submissionId))
            .run();
        })
        .immediate();
      return requireSubmission(submissionId);
    },

    /** The attempts at the given scenario ids (a canonical id and its aliases), oldest first. */
    listAttempts(rigUuid: string, scenarioIds: readonly string[]): ArenaSubmission[] {
      if (scenarioIds.length === 0) return [];
      return withRounds(
        db
          .select()
          .from(scenarioSubmission)
          .where(
            and(
              eq(scenarioSubmission.rigUuid, rigUuid),
              inArray(scenarioSubmission.scenarioItemId, [...scenarioIds]),
            ),
          )
          .orderBy(asc(scenarioSubmission.createdAt), asc(scenarioSubmission.id))
          .all(),
      );
    },

    /** Rounds still `pending` or `grading`, with their job, for the startup reconcile. */
    roundsGrading(): GradingRound[] {
      return sqlite
        .prepare<
          [],
          {
            roundId: number;
            submissionId: number;
            rigUuid: string;
            roundNo: number;
            status: "pending" | "grading";
            jobId: string | null;
          }
        >(`
          SELECT r.id AS roundId, r.submission_id AS submissionId, s.rig_uuid AS rigUuid,
            r.round_no AS roundNo, r.status, r.job_id AS jobId
          FROM scenario_round r JOIN scenario_submission s ON s.id = r.submission_id
          WHERE r.status IN ('pending', 'grading')
          ORDER BY r.id
        `)
        .all()
        .map((row) => ({ ...row, roundNo: row.roundNo === 2 ? 2 : 1 }));
    },
  };
}

export type ArenaRepository = ReturnType<typeof createArenaRepository>;
