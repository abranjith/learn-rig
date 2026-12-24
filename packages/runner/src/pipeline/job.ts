import { randomUUID } from "node:crypto";
import {
  blockedSites,
  type Manifest,
  parseManifest,
  RIG_MANIFEST_FILE,
  type RigReader,
  ulidSchema,
} from "@learn-rig/contract";
import pLimit from "p-limit";
import { inspectRepo, readHead, statusPaths } from "../git/repo.js";
import { createGitRefReader } from "../git/rig-at-ref.js";
import { IdReservations } from "../ids/reserve.js";
import { createJobLog, type JobLog, type JobLogDraft } from "../job/log.js";
import type { HeldLock } from "../locks/lock-file.js";
import { acquireRigLock, RigLockedError, rigLockKey } from "../locks/rig-lock.js";
import type { OpContext, OpDefinition, TaskPlan } from "../ops/types.js";
import { loadSkill } from "../skills/load.js";
import {
  DEFAULT_CONCURRENCY,
  DEFAULT_TASK_BUDGET_USD,
  type ExitCode,
  type JobOptions,
  MAX_CONCURRENCY,
  PipelineError,
  type RunnerEnv,
} from "./context.js";
import { preflight } from "./preflight.js";
import { type JobRun, runTask, type TaskResult, type TaskStop, UsageLimitStop } from "./task.js";

export type JobStatus = "succeeded" | "failed" | "cancelled";

/** What a job did (TASK-010 `JobResult`); also the CLI's JSON output. */
export interface JobResult {
  readonly failureStreak: number;
  readonly jobId: string;
  readonly op: string;
  readonly rig: { readonly uuid?: string; readonly id?: string; readonly path: string };
  readonly status: JobStatus;
  readonly exitCode: ExitCode;
  readonly tasks: readonly {
    readonly id: string;
    readonly scope: string;
    readonly status: TaskResult["status"];
    readonly attempts: number;
    readonly siteRequests?: TaskResult["siteRequests"];
    readonly commit?: string;
    readonly error?: { readonly code: string; readonly message: string };
    /** Notes for the user from the task's output (the Designer's suggestions, FEAT-005). */
    readonly notes?: readonly string[];
  }[];
  readonly commits: number;
  readonly costUsd: number;
  readonly planReport?: unknown;
  /** Why the job stopped early (usage limit, isolation, precondition). */
  readonly stop?: TaskStop;
}

/**
 * Concurrency, budget and model for a job: flag → rig `ops.<op>` → default (D7). The budget
 * falls back to the op's own default before the global one (FEAT-005 D8).
 */
export function jobSettings(
  op: { readonly name: string; readonly defaultBudgetUsd?: number },
  rigOps: Manifest["ops"] | undefined,
  options: JobOptions,
): { concurrency: number; budgetUsd: number; model?: string } {
  const fromRig = rigOps?.[op.name] ?? {};
  const concurrency = options.concurrency ?? fromRig.concurrency ?? DEFAULT_CONCURRENCY;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
    throw new PipelineError(2, [`concurrency must be a whole number from 1 to ${MAX_CONCURRENCY}`]);
  }
  const budgetUsd =
    options.maxBudgetUsd ?? fromRig.maxBudgetUsd ?? op.defaultBudgetUsd ?? DEFAULT_TASK_BUDGET_USD;
  if (!(budgetUsd > 0) || !Number.isFinite(budgetUsd)) {
    throw new PipelineError(2, ["the budget must be a positive number of dollars"]);
  }
  const model = options.model ?? fromRig.model;
  return { concurrency, budgetUsd, ...(model === undefined ? {} : { model }) };
}

/** The uuid and human id of the rig committed at HEAD, when its manifest reads. */
async function identityAtHead(
  repo: JobRun<unknown>["repo"],
): Promise<{ uuid: string; id: string } | undefined> {
  const commit = (await readHead(repo)).commit;
  if (commit === null) {
    return undefined;
  }
  try {
    const reader = createGitRefReader({ repoRoot: repo.repoRoot, rigPath: repo.rigPath, commit });
    const parsed = parseManifest(await reader.read(RIG_MANIFEST_FILE));
    const manifest = parsed.manifest;
    return manifest === undefined ? undefined : { uuid: manifest.uuid, id: manifest.id };
  } catch {
    return undefined;
  }
}

/** The same for a folder, which may not be a rig or in a repository yet. */
export async function committedIdentity(
  rigDir: string,
  gitEnv: RunnerEnv["gitEnv"],
): Promise<{ uuid: string; id: string } | undefined> {
  const { repo } = await inspectRepo(rigDir, gitEnv === undefined ? {} : { env: gitEnv });
  return repo === undefined ? undefined : identityAtHead(repo);
}

/** The context an op sees (plan §4 "Op"); shared by real and dry runs. */
export function createOpContext<Args>(input: {
  readonly args: Args;
  readonly jobId: string;
  readonly rigDir: string;
  readonly repo: OpContext["repo"];
  readonly head: { readonly commit: string | null };
  readonly rig: OpContext["head"];
  readonly headReader: RigReader | undefined;
  readonly agent: OpContext["agent"];
  readonly model: string | undefined;
  readonly env: Pick<
    RunnerEnv,
    "jobsDir" | "clock" | "logger" | "newUuid" | "readers" | "registry" | "openPage"
  >;
  readonly signal?: AbortSignal | undefined;
  readonly recordPlanningEvent?: OpContext["recordPlanningEvent"];
}): OpContext<Args> {
  return {
    args: input.args,
    jobId: input.jobId,
    rigDir: input.rigDir,
    repo: input.repo,
    headCommit: input.head.commit,
    head: input.rig,
    readHead: async (path) => {
      try {
        return await input.headReader?.read(path);
      } catch {
        return undefined;
      }
    },
    ...(input.agent === undefined ? {} : { agent: input.agent }),
    ...(input.model === undefined ? {} : { model: input.model }),
    jobsDir: input.env.jobsDir,
    now: input.env.clock,
    newUuid: input.env.newUuid ?? randomUUID,
    logger: input.env.logger.child({ jobId: input.jobId }),
    signal: input.signal,
    openSourceReaders: () => {
      const policy = input.rig?.manifest.sourcePolicy;
      if (policy === undefined) throw new Error("source readers require a committed rig");
      return input.env.readers({
        registry: input.env.registry,
        policy,
        blocked: blockedSites(input.rig),
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    },
    openPage: (url, options) =>
      input.env.openPage(url, {
        ...options,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      }),
    recordPlanningEvent: input.recordPlanningEvent ?? (() => {}),
  };
}

/** Checks that a job's planned tasks have unique ids and never share a node. */
export function checkPlan(tasks: readonly TaskPlan[]): void {
  const ids = new Set<string>();
  const nodes = new Map<string, string>();
  for (const task of tasks) {
    if (ids.has(task.id)) {
      throw new Error(`the op planned two tasks with the id ${task.id}`);
    }
    ids.add(task.id);
    for (const node of task.nodes) {
      const other = nodes.get(node);
      if (other !== undefined) {
        throw new Error(`the op planned tasks ${other} and ${task.id} on the same node ${node}`);
      }
      nodes.set(node, task.id);
    }
  }
}

/**
 * Runs an op on a rig (plan §7): preflight, the rig lock, then each planned task through the
 * pipeline with bounded concurrency. Commits go one at a time through the repository lock.
 * Stopping the job keeps the tasks already committed. Throws `PipelineError` when the job
 * cannot start (exit 2 or 3); otherwise the result carries the exit code.
 */
export async function runJob<Args>(
  op: OpDefinition<Args>,
  rigDir: string,
  rawArgs: unknown,
  options: JobOptions,
  env: RunnerEnv,
): Promise<JobResult> {
  if (options.jobId !== undefined && !ulidSchema.safeParse(options.jobId).success) {
    throw new PipelineError(2, [`${options.jobId} is not a valid job id (a 26-character ULID)`]);
  }
  const jobId = options.jobId ?? env.newJobId();
  const pre = await preflight(op, rigDir, rawArgs, env);
  if (pre.problems.length > 0) {
    throw PipelineError.from(pre.problems);
  }
  const { repo, head, args } = pre;
  if (repo === undefined || head === undefined || args === undefined) {
    throw new PipelineError(3, ["the repository could not be inspected"]);
  }
  const rig = pre.rig;
  const settings = jobSettings(op, rig?.manifest.ops, options);
  const startedAt = env.clock().toISOString();
  const lockInfo = { jobId, op: op.name, startedAt };

  let lock: HeldLock;
  try {
    lock = await acquireRigLock(
      env.locksDir,
      await rigLockKey({ ...(rig === undefined ? {} : { uuid: rig.manifest.uuid }), dir: rigDir }),
      lockInfo,
    );
  } catch (cause) {
    if (cause instanceof RigLockedError) {
      throw new PipelineError(3, [cause.message], "rig_locked");
    }
    throw cause;
  }
  try {
    // Someone may have changed the rig between the checks and the lock.
    const dirty = await statusPaths(repo);
    if (dirty.length > 0) {
      throw new PipelineError(
        3,
        [
          `the rig folder has uncommitted changes (${dirty.slice(0, 5).join(", ")}); commit or stash them first`,
        ],
        "rig_dirty",
      );
    }
    const instructions =
      op.mode === "agent"
        ? (await loadSkill(op.skill, op.version, env.skillsDir)).instructions
        : undefined;

    const jobLog = createJobLog(env.jobsDir, jobId, {
      clock: () => env.clock().getTime(),
      logger: env.logger,
    });
    const log: JobLog = {
      path: jobLog.path,
      write(draft: JobLogDraft) {
        const event = jobLog.write(draft);
        if (event !== undefined) {
          env.onEvent?.(event);
        }
        return event;
      },
      close: () => jobLog.close(),
    };
    try {
      return await runTasks(op, rigDir, args, options, env, {
        jobId,
        repo,
        head,
        rig,
        headReader: pre.headReader,
        agent: pre.agent,
        settings,
        lockInfo,
        instructions,
        log,
      });
    } finally {
      log.close();
    }
  } finally {
    await lock.release();
  }
}

async function runTasks<Args>(
  op: OpDefinition<Args>,
  rigDir: string,
  args: Args,
  options: JobOptions,
  env: RunnerEnv,
  job: {
    jobId: string;
    repo: JobRun<Args>["repo"];
    head: JobRun<Args>["head"];
    rig: JobRun<Args>["rig"];
    headReader: JobRun<Args>["headReader"];
    agent: OpContext["agent"];
    settings: ReturnType<typeof jobSettings>;
    lockInfo: JobRun<Args>["lockInfo"];
    instructions: string | undefined;
    log: JobLog;
  },
): Promise<JobResult> {
  const { rig, log, settings } = job;
  const rigInfo = {
    ...(rig === undefined ? {} : { uuid: rig.manifest.uuid, id: rig.manifest.id }),
    path: rigDir,
  };
  log.write({
    type: "job_start",
    op: op.name,
    opVersion: op.version,
    origin: options.origin ?? "cli",
    rig: rigInfo,
    ...(options.parent === undefined ? {} : { parent: options.parent }),
    args: op.logArgs?.(args) ?? ((args ?? {}) as Record<string, unknown>),
    ...(job.agent === undefined
      ? {}
      : { agent: { adapter: job.agent.adapter, version: job.agent.version } }),
    ...(settings.model === undefined ? {} : { model: settings.model }),
    concurrency: settings.concurrency,
    ...(op.mode === "agent" ? { maxBudgetUsd: settings.budgetUsd } : {}),
  });

  const stopper = new AbortController();
  const signal =
    env.signal === undefined ? stopper.signal : AbortSignal.any([env.signal, stopper.signal]);
  const ctx = createOpContext({
    args,
    jobId: job.jobId,
    rigDir,
    repo: job.repo,
    head: job.head,
    rig,
    headReader: job.headReader,
    agent: job.agent,
    model: settings.model,
    env,
    signal,
    recordPlanningEvent: (event) => {
      log.write(event);
    },
  });

  let tasks: readonly TaskPlan[] = [];
  let stop: TaskStop | undefined;
  let planError: { message: string; exitCode: TaskStop["exitCode"] } | undefined;
  try {
    const excluded = new Set(options.exceptNodes);
    tasks = (await op.planTasks(ctx)).filter(
      (task) => !task.nodes.some((node) => excluded.has(node)),
    );
    checkPlan(tasks);
    log.write({
      type: "job_plan",
      tasks: tasks.map((task) => ({ taskId: task.id, scope: task.scope })),
    });
    if (op.describePlan !== undefined && env.onPlan !== undefined) {
      const lines = op.describePlan(ctx, tasks, settings.budgetUsd);
      if (lines.length > 0) env.onPlan(lines);
    }
  } catch (cause) {
    planError = {
      message: (cause as Error).message,
      exitCode: cause instanceof PipelineError ? cause.exitCode : 1,
    };
    tasks = [];
  }

  let failureStreak = options.stopAfterFailures?.already ?? 0;
  const run: JobRun<Args> = {
    ...(options.undoWithParent && options.parent ? { undoParent: options.parent } : {}),
    op,
    ctx,
    env,
    repo: job.repo,
    head: job.head,
    rig,
    headReader: job.headReader,
    log,
    reservations: IdReservations.fromRig(rig),
    budgetUsd: settings.budgetUsd,
    ...(job.instructions === undefined ? {} : { instructions: job.instructions }),
    lockInfo: job.lockInfo,
    signal,
  };
  const { spending } = options;
  let active = 0;
  let waiting: (() => void)[] = [];
  /** Waits until the task's budget fits and returns it; stops the job when it never will. */
  const reserveBudget = async (): Promise<number | undefined> => {
    while (!signal.aborted) {
      const budgetUsd = spending?.fit?.(settings.budgetUsd) ?? settings.budgetUsd;
      if (spending === undefined || spending.reserve(budgetUsd)) {
        active += 1;
        return budgetUsd;
      }
      if (active === 0) {
        stop = {
          code: "spending_limit",
          exitCode: 1,
          message: `The next task may use $${settings.budgetUsd.toFixed(2)}, which doesn't fit in the spending limit. $${spending.spent.toFixed(2)} is used.`,
        };
        stopper.abort();
        return undefined;
      }
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    return undefined;
  };
  const settleBudget = (reserved: number, spent: number) => {
    active -= 1;
    spending?.settle(reserved, spent);
    const ready = waiting;
    waiting = [];
    for (const resolve of ready) resolve();
  };
  const limit = pLimit(settings.concurrency);
  const results = await Promise.all(
    tasks.map((task) =>
      limit(async (): Promise<TaskResult> => {
        const budgetUsd = await reserveBudget();
        if (budgetUsd === undefined) {
          log.write({
            type: "task_end",
            taskId: task.id,
            status: "cancelled",
            attempts: 0,
            error: {
              // A build says so itself, and counts these tasks as not started.
              code:
                stop?.code === "spending_limit" && spending?.fit !== undefined
                  ? "budget_exceeded"
                  : "aborted",
              message: "the job stopped before this task started",
            },
          });
          return { id: task.id, scope: task.scope, status: "cancelled", attempts: 0, costUsd: 0 };
        }
        let spent = budgetUsd;
        let result: TaskResult;
        try {
          result = await runTask({ ...run, budgetUsd }, task);
          spent = result.costUsd;
        } finally {
          settleBudget(budgetUsd, spent);
        }
        if (!signal.aborted && !result.stop) {
          if (result.status === "succeeded") failureStreak = 0;
          if (
            result.status === "failed" &&
            ++failureStreak >= (options.stopAfterFailures?.limit ?? Infinity)
          ) {
            stop = {
              code: "repeated_failures",
              exitCode: 1,
              message: `${failureStreak} tasks failed in a row.`,
            };
            stopper.abort();
          }
        }
        if (result.stop !== undefined && stop === undefined) {
          stop = result.stop;
          stopper.abort(result.stop.code === "usage_limited" ? new UsageLimitStop() : undefined);
        }
        return result;
      }),
    ),
  );

  const commits = results.filter((result) => result.commit !== undefined).length;
  const costUsd = results.reduce((sum, result) => sum + result.costUsd, 0);
  const userStopped = env.signal?.aborted === true;
  const anyBad = results.some(
    (result) => result.status === "failed" || result.status === "cancelled",
  );
  const status: JobStatus =
    userStopped && stop === undefined
      ? "cancelled"
      : anyBad || stop !== undefined || planError !== undefined
        ? "failed"
        : "succeeded";
  if (planError !== undefined) stop = { code: "plan_failed", ...planError };
  const exitCode: ExitCode = stop?.exitCode ?? (status === "succeeded" ? 0 : 1);
  // An op that created the rig reports its identity, read from what it committed (FEAT-005).
  const created =
    op.createsRig === true && commits > 0 ? await identityAtHead(job.repo) : undefined;
  if (stop)
    log.write({
      type: "job_stopped",
      code: stop.code,
      message: stop.message,
      ...(stop.resetsAt ? { resetsAt: stop.resetsAt } : {}),
    });
  const finalRig = created === undefined ? rigInfo : { ...created, path: rigDir };
  log.write({
    type: "job_end",
    status,
    exitCode,
    ...(created === undefined ? {} : { rigUuid: created.uuid }),
    commits,
    costUsd,
  });
  return {
    jobId: job.jobId,
    op: op.name,
    rig: finalRig,
    status,
    exitCode,
    ...(op.planReport === undefined ? {} : { planReport: op.planReport(ctx) }),
    tasks: results.map(
      ({ id, scope, status: taskStatus, attempts, commit, error, notes, siteRequests }) => ({
        id,
        scope,
        status: taskStatus,
        attempts,
        ...(commit === undefined ? {} : { commit }),
        ...(error === undefined ? {} : { error }),
        ...(siteRequests?.length ? { siteRequests } : {}),
        ...(notes === undefined ? {} : { notes }),
      }),
    ),
    commits,
    costUsd,
    failureStreak,
    ...(stop ? { stop } : {}),
  };
}
