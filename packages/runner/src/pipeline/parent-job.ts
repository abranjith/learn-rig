import { join } from "node:path";
import { ulidSchema } from "@learn-rig/contract";
import { createJobLog, type JobLogDraft } from "../job/log.js";
import { acquireLock, LockHeldError } from "../locks/lock-file.js";
import type { OpDefinition } from "../ops/types.js";
import { type ExitCode, type JobOptions, PipelineError, type RunnerEnv } from "./context.js";
import { committedIdentity, type JobResult, type JobStatus, runJob } from "./job.js";

/**
 * A job made of other jobs (FEAT-024), such as the outline and the research of `rig new`. The
 * parent holds no rig lock and makes no commits: each child is an ordinary job with its own log,
 * budget, lock and commits. The parent only keeps them together.
 */
export interface ParentJobInput {
  /** The command, e.g. `new`. */
  readonly op: string;
  readonly opVersion: string;
  readonly rigDir: string;
  /** What the log keeps of the arguments. Leave out the learner's own answers. */
  readonly logArgs: Record<string, unknown>;
  /** The parent's id, when the caller chose one; children always get new ids. */
  readonly jobId?: string;
  readonly origin?: "cli" | "shell";
}

export type RunChild = <Args>(
  op: OpDefinition<Args>,
  args: unknown,
  options?: Omit<JobOptions, "jobId" | "origin" | "parent">,
) => Promise<JobResult>;

export interface ParentJobResult<T> {
  readonly jobId: string;
  readonly status: JobStatus;
  /** The children that ran, in order. */
  readonly jobs: readonly JobResult[];
  readonly costUsd: number;
  /** What `work` returned; absent when the user stopped the job before it finished. */
  readonly value?: T;
}

/** Ends `work` when the user stopped the job: no further child may start. */
class ParentStoppedError extends Error {
  override readonly name = "ParentStoppedError";
}

/** The lock that tells `jobLiveness` the parent is alive, also between two children. */
export function parentLockPath(locksDir: string, jobId: string): string {
  return join(locksDir, `job-${jobId}.lock`);
}

/**
 * Runs `work`, which starts children one after another through `child`. A failed child is a
 * result: `work` decides whether to go on. Whatever happens, the parent's log is ended and its
 * lock released.
 */
export async function runParentJob<T>(
  input: ParentJobInput,
  env: RunnerEnv,
  work: (
    child: RunChild,
    parent: { readonly jobId: string },
  ) => Promise<{ readonly status: JobStatus; readonly value: T }>,
): Promise<ParentJobResult<T>> {
  if (input.jobId !== undefined && !ulidSchema.safeParse(input.jobId).success) {
    throw new PipelineError(2, [`${input.jobId} is not a valid job id (a 26-character ULID)`]);
  }
  const jobId = input.jobId ?? env.newJobId();
  const origin = input.origin ?? "cli";
  const jobs: JobResult[] = [];
  const stopped = () => env.signal?.aborted === true;
  const cost = () => jobs.reduce((sum, job) => sum + job.costUsd, 0);

  const lock = await acquireLock(parentLockPath(env.locksDir, jobId), {
    jobId,
    op: input.op,
    startedAt: env.clock().toISOString(),
  }).catch((cause) => {
    if (cause instanceof LockHeldError) {
      throw new PipelineError(3, [`job ${jobId} is already running: ${cause.message}`]);
    }
    throw cause;
  });
  try {
    const log = createJobLog(env.jobsDir, jobId, {
      clock: () => env.clock().getTime(),
      logger: env.logger,
    });
    const write = (draft: JobLogDraft) => {
      const event = log.write(draft);
      if (event !== undefined) {
        env.onEvent?.(event);
      }
    };
    try {
      const before = await committedIdentity(input.rigDir, env.gitEnv);
      write({
        type: "job_start",
        op: input.op,
        opVersion: input.opVersion,
        origin,
        rig: { ...before, path: input.rigDir },
        args: input.logArgs,
        concurrency: 1,
      });
      const end = (status: JobStatus, exitCode: ExitCode) => {
        const uuid = jobs.find((job) => job.rig.uuid !== undefined)?.rig.uuid ?? before?.uuid;
        write({
          type: "job_end",
          status,
          exitCode,
          ...(uuid === undefined ? {} : { rigUuid: uuid }),
          commits: 0,
          costUsd: cost(),
        });
      };
      const child: RunChild = async (op, args, options = {}) => {
        if (stopped()) {
          throw new ParentStoppedError("the job was stopped");
        }
        const result = await runJob(
          op,
          input.rigDir,
          args,
          { ...options, origin, parent: jobId, undoWithParent: input.op === "revise" },
          env,
        );
        jobs.push(result);
        return result;
      };
      try {
        const done = await work(child, { jobId });
        const status = stopped() ? "cancelled" : done.status;
        end(status, status === "succeeded" ? 0 : 1);
        return { jobId, status, jobs, costUsd: cost(), value: done.value };
      } catch (cause) {
        if (cause instanceof ParentStoppedError) {
          end("cancelled", 1);
          return { jobId, status: "cancelled", jobs, costUsd: cost() };
        }
        end(
          stopped() ? "cancelled" : "failed",
          cause instanceof PipelineError ? cause.exitCode : 1,
        );
        throw cause;
      }
    } finally {
      log.close();
    }
  } finally {
    await lock.release();
  }
}
