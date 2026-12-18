import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type GradeFailure,
  type GradeFollowUpFile,
  type GradeOutcome,
  gradeOutcomeSchema,
  type Job,
} from "@learn-rig/contract";
import {
  type Clock,
  createArenaRepository,
  createJobRepository,
  type HomeContext,
  isFinalJob,
  type LearnerDatabase,
} from "@learn-rig/store";
import { ApiError } from "../errors.js";
import type { GradeJobFiles } from "../jobs/argv.js";
import type { GradeJobRequest, JobRunner, SessionRequest } from "../jobs/runner.js";
import type { ServerLogger } from "../logger.js";

export const SUBMISSION_FILE = "submission.json";
export const FOLLOW_UP_FILE = "followup.json";
export const OUTCOME_FILE = "outcome.json";
export const MAX_OUTCOME_BYTES = 1024 * 1024;
/** A grading folder older than this is removed at startup, whatever its job says. */
export const STALE_GRADING_MS = 24 * 60 * 60 * 1000;

const posix = process.platform !== "win32";

function gradingDir(home: HomeContext, jobId: string): string {
  return join(home.layout.grading, jobId);
}

/**
 * Writes the answer files of one grade job under `<home>/grading/<jobId>/` (folder 0700, files
 * 0600): the round-1 sections and, for round 2, the stored round-1 grade with the answers.
 */
export async function prepareGrading(
  home: HomeContext,
  jobId: string,
  input: {
    readonly submission: { readonly sections: Readonly<Record<string, string>> };
    readonly followUp?: GradeFollowUpFile | undefined;
  },
): Promise<GradeJobFiles> {
  await mkdir(home.layout.grading, { recursive: true, mode: 0o700 });
  const dir = gradingDir(home, jobId);
  await mkdir(dir, { mode: 0o700 });
  if (posix) await chmod(dir, 0o700);
  const write = async (name: string, value: unknown) => {
    const path = join(dir, name);
    await writeFile(path, JSON.stringify(value), { mode: 0o600, flag: "wx" });
    return path;
  };
  const submission = await write(SUBMISSION_FILE, input.submission);
  const followUp =
    input.followUp === undefined ? undefined : await write(FOLLOW_UP_FILE, input.followUp);
  return {
    submission,
    ...(followUp === undefined ? {} : { followUp }),
    out: join(dir, OUTCOME_FILE),
  };
}

const interrupted = (message: string): GradeOutcome => ({
  ok: false,
  error: { code: "interrupted", message },
});

/**
 * Reads a grade job's `outcome.json`. A missing, oversized or invalid file reads as an
 * `interrupted` failure; `onInvalid` gets the Zod issue paths only (never text).
 */
export async function readOutcome(
  home: HomeContext,
  jobId: string,
  onInvalid?: (paths: readonly string[]) => void,
): Promise<GradeOutcome> {
  const path = join(gradingDir(home, jobId), OUTCOME_FILE);
  let text: string;
  try {
    if ((await stat(path)).size > MAX_OUTCOME_BYTES) {
      onInvalid?.(["(size)"]);
      return interrupted("the grader's result was too large");
    }
    text = await readFile(path, "utf8");
  } catch {
    return interrupted("the grader ended without a result");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    onInvalid?.(["(json)"]);
    return interrupted("the grader's result could not be read");
  }
  const parsed = gradeOutcomeSchema.safeParse(raw);
  if (!parsed.success) {
    onInvalid?.(parsed.error.issues.map((issue) => issue.path.map(String).join(".")));
    return interrupted("the grader's result could not be read");
  }
  return parsed.data;
}

export async function removeGrading(home: HomeContext, jobId: string): Promise<void> {
  await rm(gradingDir(home, jobId), { recursive: true, force: true, maxRetries: 3 });
}

export interface ArenaGradingOptions {
  readonly db: LearnerDatabase;
  readonly home: HomeContext;
  readonly jobs: JobRunner;
  readonly clock: Clock;
  readonly logger: ServerLogger;
  readonly newJobId: () => string;
}

/** What starting a round needs: the stored attempt, its round and the answers to write. */
export interface StartRoundInput {
  readonly rigUuid: string;
  readonly scenario: string;
  readonly submissionId: number;
  readonly roundId: number;
  readonly round: 1 | 2;
  readonly expectHash: string;
  readonly submission: { readonly sections: Readonly<Record<string, string>> };
  readonly followUp?: GradeFollowUpFile | undefined;
}

/**
 * The Arena's grade flow (FEAT-012 TASK-007): start a grade job for a stored round, store its
 * outcome when the job ends, and reconcile rounds left grading by a stopped server.
 */
export function createArenaGrading(options: ArenaGradingOptions) {
  const { db, home, jobs, clock, logger } = options;
  const arena = createArenaRepository(db, clock);
  const jobRepo = createJobRepository(db, clock);

  function ingest(roundId: number, outcome: GradeOutcome, cancelled: boolean): void {
    if (outcome.ok) {
      const stored = arena.storeGrade(roundId, outcome.result);
      if (stored.status === "failed") {
        logger.warn({ roundId }, "a grade did not fit its round");
      }
      return;
    }
    const failure: GradeFailure = cancelled
      ? { code: "interrupted", message: "grading was stopped" }
      : outcome.error;
    arena.failRound(roundId, failure);
  }

  return {
    /**
     * Writes the files, starts the job and marks the round `grading`. When the job cannot start,
     * the round fails (so the learner can retry), the files go, and the API error is rethrown.
     */
    async startRound(input: StartRoundInput): Promise<Job> {
      const jobId = options.newJobId();
      const files = await prepareGrading(home, jobId, input);
      let job: Job;
      try {
        job = jobs.startGrade(
          {
            rig: input.rigUuid,
            scenario: input.scenario,
            submissionId: input.submissionId,
            roundId: input.roundId,
            round: input.round,
            expectHash: input.expectHash,
            files,
          },
          jobId,
        );
      } catch (cause) {
        await removeGrading(home, jobId);
        if (cause instanceof ApiError) {
          arena.failRound(input.roundId, {
            code: cause.code === "rig_unavailable" ? "rig_unavailable" : "interrupted",
            message: cause.message,
          });
        }
        throw cause;
      }
      arena.markGrading(input.roundId, job.id);
      logger.debug(
        { jobId: job.id, submissionId: input.submissionId, round: input.round },
        "grade job started",
      );
      return job;
    },

    /** `JobRunner.onFinish`: stores the outcome of a grade job and removes its files. */
    async onJobFinish(job: Job, request: SessionRequest): Promise<void> {
      if (request.op !== "grade") return;
      const grade: GradeJobRequest = request;
      const outcome = await readOutcome(home, job.id, (paths) =>
        logger.warn({ jobId: job.id, paths }, "invalid grade outcome"),
      );
      ingest(grade.roundId, outcome, job.status === "cancelled" && !outcome.ok);
      await removeGrading(home, job.id);
      logger.debug(
        { jobId: job.id, submissionId: grade.submissionId, round: grade.round, status: job.status },
        "grade job finished",
      );
    },

    /**
     * After `jobs.reconcile()` at startup: a round whose job ended (or never started) while the
     * server was down takes the job's outcome file, else fails `interrupted`. Then every grading
     * folder of a final or unknown job, and any older than 24 hours, is removed.
     */
    async reconcile(): Promise<{ ingested: number; removed: number }> {
      let ingested = 0;
      for (const round of arena.roundsGrading()) {
        const job = round.jobId === null ? undefined : jobRepo.getJob(round.jobId);
        if (job !== undefined && !isFinalJob(job.status)) continue;
        const outcome =
          round.jobId === null
            ? interrupted("the server stopped before grading started")
            : await readOutcome(home, round.jobId, (paths) =>
                logger.warn({ jobId: round.jobId, paths }, "invalid grade outcome"),
              );
        ingest(round.roundId, outcome, false);
        ingested++;
      }
      let removed = 0;
      let names: string[] = [];
      try {
        names = await readdir(home.layout.grading);
      } catch {
        return { ingested, removed };
      }
      const now = clock();
      for (const name of names) {
        const job = jobRepo.getJob(name);
        let stale = false;
        try {
          stale = now - (await stat(join(home.layout.grading, name))).mtimeMs > STALE_GRADING_MS;
        } catch {
          continue;
        }
        if (job === undefined || isFinalJob(job.status) || stale) {
          await removeGrading(home, name);
          removed++;
        }
      }
      return { ingested, removed };
    },
  };
}

export type ArenaGrading = ReturnType<typeof createArenaGrading>;
