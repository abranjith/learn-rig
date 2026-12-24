import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type BuildArgs,
  type BuildControl,
  type BuildPart,
  type BuildProblem,
  type BuildReason,
  type BuildState,
  buildParts,
  buildTotals,
  FIELD_SINCE,
  loadRig,
  parseJobLog,
  phaseJob,
  previewUpdate,
  type Rig,
  rangeExcludesBefore,
  ulidSchema,
  validateRig,
} from "@learn-rig/contract";
import { planAssess } from "../assess/plan.js";
import { planAuthor } from "../author/plan.js";
import { inspectRepo } from "../git/repo.js";
import { createGitRefReader } from "../git/rig-at-ref.js";
import { createJobLog, firstEvent, type JobLogDraft, jobLogPath } from "../job/log.js";
import { lockHolder } from "../locks/lock-file.js";
import { approveOp } from "../ops/approve.js";
import { assessOp } from "../ops/assess.js";
import { authorOp } from "../ops/author.js";
import { planEditOp } from "../ops/plan-edit.js";
import type { OpDefinition } from "../ops/types.js";
import {
  type ExitCode,
  type JobOptions,
  PipelineError,
  type RunnerEnv,
} from "../pipeline/context.js";
import { type JobResult, jobSettings, runJob } from "../pipeline/job.js";
import { createSpendingLimit } from "../pipeline/spending.js";
import { checkPlanned } from "./check-planned.js";
import { lockBuild } from "./lock.js";
import { realSleep, type Sleep, waitUntil } from "./wait.js";

export interface BuildInput {
  rigDir: string;
  name?: string;
  args: BuildArgs;
  options: JobOptions;
}
export interface BuildResult {
  warnings: string[];
  buildId: string | null;
  state: BuildState;
  reason: BuildReason;
  exitCode: ExitCode;
  parts: BuildPart[];
  failed: BuildProblem[];
  skipped: BuildProblem[];
  commits: number;
  costUsd: number;
  continueCommand: string;
  message: string;
}

/** The switches of a running build. The runner doesn't know where they are kept. */
export interface BuildControls {
  create(buildId: string, control: Omit<BuildControl, "v">): Promise<void>;
  /** Undefined when it can't be read; the build keeps the last value it knew. */
  read(buildId: string): Promise<Pick<BuildControl, "pauseAfterPart"> | undefined>;
  remove(buildId: string): Promise<void>;
}

export interface BuildEnv extends RunnerEnv {
  readonly sleep?: Sleep;
  readonly control?: BuildControls;
}

/** What one part did in this build. A usage limit can split it over several jobs. */
interface PartRun {
  readonly jobs: string[];
  costUsd: number;
  readonly failed: BuildProblem[];
  skipped: BuildProblem[];
  /** Its last `part_end` is written, so it doesn't run again in this build. */
  ended: boolean;
}

const MAX_FAILURES_IN_A_ROW = 5;
const MAX_LIMITS_IN_A_ROW = 3;
const SHORTEST_WAIT_MS = 60_000;
const BUSY_POLL_MS = 5_000;
const MAX_LISTED = 200;

async function committed(input: BuildInput, env: RunnerEnv) {
  const { repo, head, problems } = await inspectRepo(
    input.rigDir,
    env.gitEnv ? { env: env.gitEnv } : {},
  );
  if (!repo || !head?.commit || problems.length)
    throw new PipelineError(
      3,
      problems.length ? problems.map((p) => p.message) : ["Commit the course before building it."],
      problems.length === 1 ? problems[0]?.code : undefined,
    );
  const { rig, diagnostics } = await loadRig(createGitRefReader({ ...repo, commit: head.commit }));
  const errors = [...diagnostics, ...(rig ? validateRig(rig) : [])].filter(
    (d) => d.severity === "error",
  );
  if (!rig || errors.length)
    throw new PipelineError(
      2,
      errors.length ? errors.map((d) => d.message) : ["The course could not be loaded."],
    );
  const name = input.name ?? input.rigDir;
  if (
    rig.curriculum?.status !== "approved" &&
    !(input.args.approve && rig.curriculum?.status === "proposed")
  )
    throw new PipelineError(3, [
      `Review the plan with rig plan ${name}. Run rig approve ${name} or rig build ${name} --approve.`,
    ]);
  return rig;
}

/** The newest earlier build of this course, when it didn't finish everything. */
async function unfinishedBuild(dir: string, uuid: string): Promise<string | undefined> {
  const names = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".jsonl"));
  for (const name of names.sort().reverse()) {
    const first = await firstEvent(join(dir, name)).catch(() => undefined);
    if (first?.type !== "job_start" || first.op !== "build" || first.rig.uuid !== uuid) continue;
    const { events } = parseJobLog(await readFile(jobLogPath(dir, first.jobId), "utf8"));
    return events.some((e) => e.type === "build_state" && e.reason === "complete")
      ? undefined
      : first.jobId;
  }
  return undefined;
}

const partsOf = (rig: Rig) => buildParts(rig, { availableOps: ["author", "assess"] });

/** What a plan edit can change. Writing lessons adds flashcards, so those totals don't count. */
function outlineOf(rig: Rig, parts: readonly BuildPart[]): string {
  const { lessons, challenges } = buildTotals(rig);
  return JSON.stringify([
    parts.map((p) => [p.id, p.title, p.op, p.unit, p.unit === "card" ? 0 : p.total]),
    lessons.total,
    challenges.total,
  ]);
}

/** The job of a part and what it would do now. */
function partPlan(rig: Rig, part: BuildPart) {
  const phase = rig.manifest.phases[part.index - 1];
  if (!phase) throw new PipelineError(2, ["Missing part"]);
  const job = phaseJob(phase);
  if ("problem" in job) throw new PipelineError(2, [job.problem]);
  const plan = job.op === "author" ? planAuthor(rig, job.args) : planAssess(rig, job.args);
  const { level } = job.args;
  const skipped: BuildProblem[] = plan.skipped
    .filter((s) => s.code === "needs_lessons")
    .map(({ node, reason, code }) => ({
      node,
      scope: `node:${node}/${part.unit === "challenge" ? "scenarios" : (level ?? part.unit)}${part.unit === "bridge" ? "/bridges" : ""}`,
      level,
      code,
      message: reason.slice(0, 500),
    }));
  return { job, tasks: plan.tasks, skipped, level };
}

function settingsFor(rig: Rig, part: BuildPart, options: JobOptions) {
  return jobSettings(part.op === "author" ? authorOp : assessOp, rig.manifest.ops, options);
}

/** Lessons that failed by themselves, not because the whole job stopped. */
function failuresOf(
  child: JobResult,
  { tasks, level }: Pick<ReturnType<typeof partPlan>, "tasks" | "level">,
): BuildProblem[] {
  return child.tasks.flatMap(({ id, scope, status, error, siteRequests }) => {
    const node = tasks.find((task) => task.id === id)?.nodes[0];
    if (status !== "failed" || !node || (child.stop && error?.code === child.stop.code)) return [];
    return [
      {
        scope,
        node,
        level,
        code: error?.code ?? "failed",
        message: (error?.message ?? "Could not write this lesson.").slice(0, 500),
        siteRequests: siteRequests?.map(({ depth: _, ...request }) => request),
      },
    ];
  });
}

/**
 * Writes every unfinished part of a course, one ordinary job per part (FEAT-026). What is done is
 * read from `HEAD` before each part, so a new build goes on where an earlier one ended, and the
 * plan may change between two parts.
 */
export async function runBuild(input: BuildInput, env: BuildEnv): Promise<BuildResult> {
  const { rigDir, options, args } = input;
  const { signal, clock, control, sleep = realSleep } = env;
  const name = input.name ?? rigDir;
  const buildId = options.jobId ?? env.newJobId();
  if (!ulidSchema.safeParse(buildId).success) throw new PipelineError(2, ["Invalid build id"]);
  if (args.maxTotalUsd !== undefined && !(args.maxTotalUsd > 0 && args.maxTotalUsd < Infinity))
    throw new PipelineError(2, ["--max-total-usd must be a positive number of dollars"]);
  const origin = options.origin ?? "cli";
  const stopped = () => signal?.aborted === true;
  let rig = await committed(input, env);
  const { uuid, id } = rig.manifest;
  const result: BuildResult = {
    warnings: [],
    buildId: null,
    state: "finished",
    reason: "complete",
    exitCode: 0,
    parts: partsOf(rig),
    failed: [],
    skipped: [],
    commits: 0,
    costUsd: 0,
    continueCommand: `rig build ${name}`,
    message: "Every part is done",
  };
  const take = (next: Rig) => {
    if (next.manifest.uuid !== uuid)
      throw new PipelineError(3, ["The course changed during this build."]);
    rig = next;
    result.parts = partsOf(rig);
  };
  const lock = await lockBuild(env, uuid, buildId);
  try {
    take(await committed(input, env));
    /** `--approve` applies the changes that wait, as it approves a proposed plan. */
    const updates = args.approve && rig.curriculum?.pendingChangeSet !== undefined;
    if (args.approve && rig.curriculum?.status === "approved" && !updates)
      result.warnings.push("The course is already approved. Use rig approve for waiting sites.");
    const ahead = updates ? partsOf(previewUpdate(rig).after) : result.parts;
    const firstPart = ahead.find((part) => part.state !== "done");
    if (!firstPart && rig.curriculum?.status === "approved" && !updates) return result;
    if (firstPart) {
      const { budgetUsd } = settingsFor(rig, firstPart, options);
      if (args.maxTotalUsd !== undefined && args.maxTotalUsd < budgetUsd)
        throw new PipelineError(2, [
          `--max-total-usd must be at least $${budgetUsd.toFixed(2)}, the most one task may use. Raise it, or lower the limit per task with --max-budget-usd.`,
        ]);
    }
    result.buildId = buildId;
    const continues = await unfinishedBuild(env.jobsDir, uuid);
    const spending =
      args.maxTotalUsd === undefined ? undefined : createSpendingLimit(args.maxTotalUsd);
    let pause = args.pauseAfterPart;
    const log = createJobLog(env.jobsDir, buildId, {
      strict: true,
      clock: () => clock().getTime(),
    });
    const emit = (draft: JobLogDraft) => {
      const event = log.write(draft);
      if (event) env.onEvent?.(event);
    };
    const runs = new Map<string, PartRun>();
    const finish = (
      state: BuildState,
      reason: BuildReason,
      exitCode: ExitCode,
      message: string,
    ) => {
      const all = [...runs.values()];
      Object.assign(result, {
        state,
        reason,
        exitCode,
        message,
        failed: reason === "complete" ? [] : all.flatMap((run) => run.failed),
        skipped: reason === "complete" ? [] : all.flatMap((run) => run.skipped),
      });
      emit({ type: "build_state", state, reason, message: message.slice(0, 500) });
      emit({
        type: "job_end",
        status: reason === "cancelled" ? "cancelled" : exitCode === 0 ? "succeeded" : "failed",
        exitCode,
        commits: result.commits,
        costUsd: result.costUsd,
      });
      return result;
    };
    const cancelled = () => finish("stopped", "cancelled", 1, "Build cancelled.");
    const pauseBuild = (reason: BuildReason, message: string) => {
      const flags = [
        ...(pause ? ["--pause-after-part"] : []),
        ...(args.maxTotalUsd === undefined ? [] : [`--max-total-usd ${args.maxTotalUsd}`]),
      ];
      result.continueCommand = ["rig build", name, ...flags].join(" ");
      return finish("paused", reason, 0, `${message} Continue with ${result.continueCommand}`);
    };

    const running = () =>
      emit({ type: "build_state", state: "running", message: "Building the course." });
    let outline = "";
    const announcePlan = () => {
      const next = outlineOf(rig, result.parts);
      if (next === outline) return;
      outline = next;
      emit({
        type: "build_plan",
        parts: result.parts,
        totals: buildTotals(rig),
        ...(continues ? { continues } : {}),
      });
    };

    const courseHeld = async () =>
      (await lockHolder(join(env.locksDir, `${uuid}.lock`))) !== undefined;
    const waitForCourse = async () => {
      emit({
        type: "build_state",
        state: "waiting",
        reason: "course_busy",
        message: "Another job is using this course. The build goes on when it is done.",
      });
      do {
        await sleep(BUSY_POLL_MS, signal);
      } while (!stopped() && (await courseHeld()));
      if (!stopped()) running();
    };
    /** Loads the course at `HEAD`. Another job may be between writing and committing. */
    const refresh = async () => {
      let lookedAgain = false;
      while (!stopped()) {
        try {
          take(await committed(input, env));
          announcePlan();
          return;
        } catch (cause) {
          if (!(cause instanceof PipelineError) || cause.code !== "rig_dirty") throw cause;
          if (await courseHeld()) {
            await waitForCourse();
            lookedAgain = false;
          } else if (lookedAgain) {
            throw cause;
          } else {
            // That job may have ended between the two checks.
            lookedAgain = true;
          }
        }
      }
    };
    /** Runs a job of this build; undefined when the course was busy, so look at it again. */
    const runChild = async <Args>(
      op: OpDefinition<Args>,
      jobArgs: unknown,
      childOptions: JobOptions,
      onStart?: () => void,
    ): Promise<JobResult | undefined> => {
      try {
        const child = await runJob(
          op,
          rigDir,
          jobArgs,
          { ...childOptions, parent: buildId, origin },
          {
            ...env,
            onEvent(event) {
              if (event.type === "job_start") onStart?.();
              env.onEvent?.(event);
            },
          },
        );
        result.commits += child.commits;
        result.costUsd += child.costUsd;
        return child;
      } catch (cause) {
        if (!(cause instanceof PipelineError)) throw cause;
        if (cause.code === "rig_locked") await waitForCourse();
        else if (cause.code !== "rig_dirty") throw cause;
        return undefined;
      }
    };
    /** A job before the first part. It isn't undone together with the build. */
    const prepare = async <Args>(
      op: OpDefinition<Args>,
      jobArgs: unknown,
      needed: () => boolean,
    ) => {
      while (needed() && !stopped()) {
        const setup = await runChild(op, jobArgs, { jobId: env.newJobId() });
        if (setup && setup.exitCode !== 0 && !stopped())
          throw new PipelineError(setup.exitCode, [
            setup.stop?.message ??
              setup.tasks.find((task) => task.error)?.error?.message ??
              "Could not prepare the course.",
          ]);
        await refresh();
        if (setup) return;
      }
    };

    const endPart = (
      part: BuildPart,
      run: PartRun,
      status: "complete" | "incomplete" | "skipped" | "interrupted",
    ) => {
      const { jobs, costUsd, failed, skipped } = run;
      run.ended = status !== "interrupted";
      const more = {
        failed: Math.max(0, failed.length - MAX_LISTED),
        skipped: Math.max(0, skipped.length - MAX_LISTED),
      };
      emit({
        type: "part_end",
        part: part.id,
        index: part.index,
        of: part.of,
        status,
        jobs: [...jobs],
        done: part.done,
        total: part.total,
        costUsd,
        failed: failed.slice(0, MAX_LISTED),
        skipped: skipped.slice(0, MAX_LISTED),
        ...(more.failed + more.skipped > 0 ? { more } : {}),
      });
    };
    const nextPart = () =>
      result.parts.find((part) => part.state !== "done" && runs.get(part.id)?.ended !== true);

    try {
      emit({
        type: "job_start",
        op: "build",
        opVersion: "1.0.0",
        origin,
        rig: { uuid, id, path: rigDir },
        args: { ...args },
        concurrency: 1,
      });
      announcePlan();
      running();
      await control?.create(buildId, { rigUuid: uuid, pauseAfterPart: pause });
      try {
        await prepare(
          approveOp,
          {},
          () =>
            rig.curriculum?.status === "proposed" ||
            (updates && rig.curriculum?.pendingChangeSet !== undefined),
        );
      } catch (cause) {
        if (cause instanceof PipelineError)
          return finish("stopped", "approval_failed", cause.exitCode, cause.message);
        throw cause;
      }
      await prepare(
        planEditOp,
        { edits: [{ type: "contract-range", range: `^${FIELD_SINCE.requests}` }] },
        () => !rangeExcludesBefore(rig.manifest.contract, FIELD_SINCE.requests),
      );
      if (stopped()) return cancelled();
      result.warnings.push(...(await checkPlanned(rig, env, emit)));

      let failureStreak = 0;
      let limitsInARow = 0;
      while (true) {
        await refresh();
        if (stopped()) return cancelled();
        // Another job may have written the rest of a part while the build waited.
        for (const part of result.parts) {
          const run = runs.get(part.id);
          if (run && !run.ended && run.jobs.length > 0 && part.state === "done")
            endPart(part, run, "complete");
        }
        const part = nextPart();
        if (!part) break;
        const run: PartRun = runs.get(part.id) ?? {
          jobs: [],
          costUsd: 0,
          failed: [],
          skipped: [],
          ended: false,
        };
        runs.set(part.id, run);
        const planned = partPlan(rig, part);
        run.skipped = planned.skipped;
        const failedNodes = run.failed.map(({ node }) => node);
        if (!planned.tasks.some(({ nodes }) => !nodes.some((n) => failedNodes.includes(n)))) {
          endPart(part, run, run.jobs.length > 0 ? "incomplete" : "skipped");
          continue;
        }
        const childJobId = env.newJobId();
        const { job } = planned;
        const childOptions: JobOptions = {
          ...options,
          jobId: childJobId,
          undoWithParent: true,
          exceptNodes: failedNodes,
          stopAfterFailures: { limit: MAX_FAILURES_IN_A_ROW, already: failureStreak },
          ...(spending ? { spending } : {}),
        };
        const started = () =>
          emit({
            type: "part_start",
            part: part.id,
            index: part.index,
            of: part.of,
            unit: part.unit,
            childJobId,
            done: part.done,
            total: part.total,
          });
        const child =
          job.op === "author"
            ? await runChild(authorOp, job.args, childOptions, started)
            : await runChild(assessOp, job.args, childOptions, started);
        if (!child) continue;
        failureStreak = child.failureStreak;
        run.jobs.push(child.jobId);
        run.costUsd += child.costUsd;
        run.failed.push(...failuresOf(child, planned));
        try {
          await refresh();
        } catch (cause) {
          endPart({ ...part, done: part.done + child.commits }, run, "interrupted");
          throw cause;
        }
        const now = result.parts.find((p) => p.id === part.id) ?? part;
        const { stop } = child;
        endPart(
          now,
          run,
          now.state === "done" ? "complete" : stop || stopped() ? "interrupted" : "incomplete",
        );
        if (stopped()) return cancelled();
        if (stop?.code === "usage_limited") {
          limitsInARow = child.commits > 0 ? 0 : limitsInARow + 1;
          const resets = stop.resetsAt === undefined ? Number.NaN : Date.parse(stop.resetsAt);
          if (Number.isNaN(resets) || limitsInARow >= MAX_LIMITS_IN_A_ROW)
            return pauseBuild("usage_limit", "The agent's usage limit is reached.");
          const time = Math.max(resets, clock().getTime() + SHORTEST_WAIT_MS);
          const continuesAt = new Date(time).toISOString();
          emit({
            type: "build_state",
            state: "waiting",
            reason: "usage_limit",
            message: `The agent's usage limit is reached. The build goes on at ${continuesAt}.`,
            continuesAt,
          });
          await waitUntil(time, { clock, sleep, signal });
          if (stopped()) return cancelled();
          running();
          continue;
        }
        limitsInARow = 0;
        if (stop?.code === "spending_limit")
          return pauseBuild(
            "spending_limit",
            `This build used $${spending?.spent.toFixed(2)} of its $${args.maxTotalUsd?.toFixed(2)} limit, and the next task may not fit. Continuing starts a new limit.`,
          );
        if (stop)
          return finish(
            "stopped",
            stop.code === "repeated_failures" ? "repeated_failures" : "job_stopped",
            child.exitCode,
            stop.message,
          );
        pause = (await control?.read(buildId))?.pauseAfterPart ?? pause;
        if (pause && nextPart())
          return pauseBuild("review", `Paused after part ${now.index} of ${now.of}.`);
      }
      if (result.parts.some((part) => part.state !== "done"))
        return finish(
          "finished",
          "incomplete",
          1,
          `Run ${result.continueCommand} again to retry unfinished lessons.`,
        );
      return finish("finished", "complete", 0, "Every part is done");
    } catch (cause) {
      if (cause instanceof PipelineError)
        return finish("stopped", "not_ready", cause.exitCode, cause.message);
      throw cause;
    } finally {
      log.close();
      await control?.remove(buildId);
    }
  } finally {
    await lock.release();
  }
}
