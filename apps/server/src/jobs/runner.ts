import { mkdirSync, realpathSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  BUILD_SETUP_OPS,
  type BuildProblem,
  type BuildSummary,
  checkNames,
  checkPlanEdits,
  type Job,
  type JobLogEvent,
  type JobRequest,
  jobRequestSchema,
  openWebRun,
  type PlanEditProblem,
  type Rig,
  ulidSchema,
  updatePath,
} from "@learn-rig/contract";
import {
  type CatalogRow,
  type Clock,
  createBuildRepository,
  createJobRepository,
  type HomeContext,
  importJobLogs,
  isFinalJob,
  isUndoGroup,
  type JobRecord,
  jobLiveness,
  type LearnerDatabase,
  pathKey,
  processExists,
  readBuildControl,
  readJobEvents,
  rigLockHeld,
  saveJobLog,
  summarizeJobLog,
  writeBuildControl,
} from "@learn-rig/store";
import { BuildHistory } from "../builds/history.js";
import { currentBuildState, endedBuildState, phaseOf, summarizeBuild } from "../builds/summary.js";
import { ANSWERS_FILE } from "../courses/create.js";
import { ApiError, validate } from "../errors.js";
import type { ServerLogger } from "../logger.js";
import { buildGradeArgv, buildJobArgv, buildNewArgv, type GradeJobFiles } from "./argv.js";
import { CompactLog, compactEvents } from "./compact.js";
import { type FollowerUpdate, JobFollower, PARENT_OPS } from "./follower.js";
import { LiveContent } from "./live-content.js";
import { JobOutput } from "./output.js";
import type { PtyFactory, PtyProcess } from "./pty.js";
import { JobTail } from "./tail.js";

export interface RigCommand {
  file: string;
  args: readonly string[];
}

/**
 * An Arena grade job (FEAT-012). Started only by the server itself, never through
 * `POST /api/jobs`: the request is built from stored rows and server-made files.
 */
export interface GradeJobRequest {
  readonly op: "grade";
  readonly rig: string;
  readonly scenario: string;
  readonly submissionId: number;
  readonly roundId: number;
  readonly round: 1 | 2;
  readonly expectHash: string;
  readonly files: GradeJobFiles;
}

/**
 * A course created in the app (FEAT-029). Started only by the server's creation service, which
 * checks everything first and writes the answers to a private file.
 */
export interface NewRigJobRequest {
  readonly op: "new";
  /** The short name, which is also the folder's name. */
  readonly id: string;
  readonly library: string;
  /** The private file with the learner's answers. */
  readonly answers: string;
  readonly sources: readonly string[];
  readonly gitInit: boolean;
  readonly model?: string | undefined;
  readonly maxTotalUsd?: number | undefined;
}

/** What a running job was started with. */
export type SessionRequest = JobRequest | GradeJobRequest | NewRigJobRequest;

export interface JobRunnerOptions {
  db: LearnerDatabase;
  home: HomeContext;
  rigCommand: RigCommand;
  pty: PtyFactory;
  clock: Clock;
  newJobId(): string;
  findRig(uuid: string): CatalogRow | undefined;
  /** The course as last read, to refuse plan edits that can't work before a process starts. */
  loadedRig?(uuid: string): Rig | undefined;
  /** Reloads a course after a job. */
  refresh(uuid: string): Promise<void>;
  /** Reloads a course while a job still writes it. */
  refreshSoon?(uuid: string): Promise<void>;
  /** Looks for new courses too. */
  refreshAll?(): Promise<void>;
  /** The readable course in this folder. */
  findRigAt?(path: string): CatalogRow | undefined;
  logger: ServerLogger;
  env?: NodeJS.ProcessEnv;
  hostname?: string;
  isAlive?: (pid: number) => boolean;
  /** Called when a job ends, after its row is final and before subscribers hear of it. */
  onFinish?: (job: Job, request: SessionRequest) => Promise<void> | void;
}

export type JobUpdate =
  | { type: "output"; data: string }
  | { type: "event"; event: JobLogEvent }
  | { type: "child"; job: Job; events: readonly JobLogEvent[] }
  | { type: "content"; rig: string }
  | { type: "status"; job: Job };

export interface JobSnapshot {
  type: "snapshot";
  job: Job;
  output: string;
  truncated: boolean;
  events: readonly JobLogEvent[];
}

type Subscriber = (update: JobUpdate) => void;
interface RunningJob {
  id: string;
  request: SessionRequest;
  /** The course; null while the job that creates it hasn't saved it. */
  rigUuid: string | null;
  linking?: Promise<void> | undefined;
  process: PtyProcess;
  tail: JobTail;
  output: JobOutput;
  log: CompactLog;
  content: LiveContent | undefined;
  /** A build that waits runs no part, so it takes no place among the running jobs. */
  waiting: boolean;
  subscribers: Set<Subscriber>;
  done: Promise<void>;
  settle(): void;
  interval?: NodeJS.Timeout;
  killTimer?: NodeJS.Timeout;
  expiration?: NodeJS.Timeout;
  polling?: Promise<void>;
  cancelled: boolean;
  exiting: boolean;
}

const emptyProgress = () => ({
  tasksPlanned: 0,
  tasksStarted: 0,
  tasksEnded: 0,
  costUsd: 0,
});

/**
 * Jobs that change the course without commits in their own log, or in a way that needs a reload.
 * A plan edit that was refused reloads too: the page that asked for it was out of date.
 */
const RELOAD_OPS: readonly string[] = ["review", "approve", "plan-edit", "research", ...PARENT_OPS];
const PARENTS: readonly string[] = PARENT_OPS;
const SETUP_OPS: readonly string[] = BUILD_SETUP_OPS;
const MAX_RUNNING = 4;
const ACTIVE_RECONCILE_MS = 2000;

function serialize(row: JobRecord, progress?: Job["progress"]): Job {
  return {
    ...row,
    startedAt: row.startedAt?.getTime() ?? null,
    endedAt: row.endedAt?.getTime() ?? null,
    decidedAt: row.decidedAt?.getTime() ?? null,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
    commits: row.commits.map((commit) => ({
      ...commit,
      committedAt: commit.committedAt.getTime(),
    })),
    ...(progress ? { progress } : {}),
  };
}

interface LaunchSpec {
  request: SessionRequest;
  id?: string;
  args: Record<string, unknown>;
  argv: (cwd: string, id: string) => string[];
  terminal?: { cols: number; rows: number } | undefined;
  check?: () => void;
}

function refuseEdits(
  problems: readonly PlanEditProblem[],
  path: (problem: PlanEditProblem) => string,
): void {
  if (problems.length === 0) return;
  throw new ApiError(
    409,
    "plan_edit_refused",
    "The plan was not changed",
    problems.map((problem) => ({
      path: path(problem),
      message: problem.message,
      code: problem.code,
    })),
  );
}

/** Refuses what this course can't take, or not yet (FEAT-030 section 1.1). */
function checkCourse(rig: Rig, request: JobRequest): void {
  if (request.op === "plan-edit")
    refuseEdits(checkPlanEdits(rig, request.args.edits), ({ index }) => `args.edits.${index}`);
  if (request.op === "revise" && request.args.deepen !== undefined)
    refuseEdits(
      checkPlanEdits(rig, [{ type: "deepen", ...request.args.deepen }]),
      () => "args.deepen",
    );
  const { path } = updatePath(rig, request);
  if (path === "plan")
    throw new ApiError(409, "needs_plan", "These lessons need sources and a plan first");
  if (path === "preview")
    throw new ApiError(409, "needs_preview", "Check the sources and look at the result first");
}

export class JobRunner {
  readonly #options: JobRunnerOptions;
  readonly #repo: ReturnType<typeof createJobRepository>;
  readonly #builds: ReturnType<typeof createBuildRepository>;
  readonly #sessions = new Map<string, RunningJob>();
  readonly #active = new Set<string>();
  /** Jobs whose rows this server keeps itself. The import reads this set while it runs. */
  readonly #own = new Set<string>();
  /** By the id of the parent job. */
  readonly #followers = new Map<string, JobFollower>();
  readonly #watchers = new Map<string, Set<Subscriber>>();
  /** What the newest build of each course did, once it has ended. */
  readonly #histories = new Map<string, BuildHistory>();
  readonly #pauseAfterPart = new Map<string, boolean>();
  #reconciledAt = Number.NEGATIVE_INFINITY;
  #importing: Promise<{ imported: number; skipped: number }> | undefined;
  #closed = false;

  constructor(options: JobRunnerOptions) {
    this.#options = options;
    this.#repo = createJobRepository(options.db, options.clock);
    this.#builds = createBuildRepository(options.db, options.clock);
  }

  /**
   * Starts what the app asked for. First it refuses an open-web run on a course with the
   * learner's own sources when they didn't agree to exactly the names it would use; the op
   * checks that again, and its check is the one that counts.
   */
  async request(input: unknown): Promise<Job> {
    const request = validate(jobRequestSchema, input);
    if (request.op === "revise" || request.op === "research") {
      const rig = this.#options.loadedRig?.(request.rig);
      const run = rig === undefined ? null : openWebRun(rig, request);
      if (run && (await checkNames(run.rig, run.scope, request.args)).state !== "agreed")
        throw new ApiError(
          409,
          "names_changed",
          "Agree to the names this course may share for this run",
        );
    }
    return this.start(request);
  }

  #noteFile(id: string) {
    return join(this.#options.home.layout.creating, id, ANSWERS_FILE);
  }

  #removeNote(id: string) {
    try {
      rmSync(this.#noteFile(id), { force: true });
      rmdirSync(join(this.#options.home.layout.creating, id));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        this.#options.logger.warn({ jobId: id }, "could not remove the private note file");
    }
  }

  start(input: unknown): Job {
    if (this.#closed) throw new ApiError(409, "not_running", "The server is shutting down");
    const request = validate(jobRequestSchema, input);
    const args: Record<string, unknown> = { ...request.args };
    delete args.note;
    return this.#launch({
      request,
      args: { ...args, ...(request.flags ? { flags: request.flags } : {}) },
      argv: (rigPath, id) => buildJobArgv(request, rigPath, id, this.#noteFile(id)),
      terminal: request.terminal,
      check: () => {
        const rig = this.#options.loadedRig?.(request.rig);
        // The command checks the committed course again, and has the last word.
        if (rig !== undefined) checkCourse(rig, request);
        if (request.op !== "revert") return;
        const target = this.#repo.getJob(request.args.job);
        if (
          !target ||
          target.rigUuid !== request.rig ||
          this.#decision(target) !== "pending" ||
          !isFinalJob(target.status)
        ) {
          throw new ApiError(
            409,
            "not_pending",
            "The target job has no pending changes for this rig",
          );
        }
      },
    });
  }

  /**
   * Starts an Arena grade job with a job id chosen beforehand (its files are already written
   * under that id). The same availability and job-count checks as `start`; grade jobs never
   * wait for an author job, nor block one (D1).
   */
  startGrade(request: Omit<GradeJobRequest, "op">, jobId: string): Job {
    if (this.#closed) throw new ApiError(409, "not_running", "The server is shutting down");
    const grade: GradeJobRequest = { op: "grade", ...request };
    return this.#launch({
      request: grade,
      id: jobId,
      args: { scenario: grade.scenario, submission: grade.submissionId, round: grade.round },
      argv: (rigPath, id) =>
        buildGradeArgv({
          rigPath,
          scenario: grade.scenario,
          files: grade.files,
          expectHash: grade.expectHash,
          jobId: id,
        }),
    });
  }

  /**
   * Starts `rig new` for the app's form, with a job id chosen beforehand (the answers file is
   * already written under that id). The job has no course until its outline is saved.
   */
  startNew(request: Omit<NewRigJobRequest, "op">, jobId: string): Job {
    if (this.#closed) throw new ApiError(409, "not_running", "The server is shutting down");
    const creation: NewRigJobRequest = { op: "new", ...request };
    const { id, library, sources, model, maxTotalUsd } = creation;
    if (this.#running().some(({ request }) => request.op === "new" && request.id === id))
      throw new ApiError(409, "course_id_taken", "A course with this name is being created", [
        { path: "id", message: "taken" },
      ]);
    const flags = {
      ...(model === undefined ? {} : { model }),
      ...(maxTotalUsd === undefined ? {} : { maxTotalUsd }),
    };
    return this.#spawn(
      {
        request: creation,
        id: jobId,
        // Clients get these, so they hold none of the answers.
        args: {
          id,
          ...(sources.length > 0 ? { sources } : {}),
          ...(Object.keys(flags).length > 0 ? { flags } : {}),
        },
        argv: (_cwd, job) => buildNewArgv({ ...creation, jobId: job }),
      },
      { cwd: library, rigUuid: null },
    );
  }

  /** Starts a job for a course that exists. */
  #launch(spec: LaunchSpec & { request: JobRequest | GradeJobRequest }): Job {
    const { request } = spec;
    const rig = this.#options.findRig(request.rig);
    if (rig?.availability !== "available" || !rig.path) {
      throw new ApiError(409, "rig_unavailable", "Rig is unavailable");
    }
    let actualPath: string;
    try {
      actualPath = realpathSync(rig.path);
    } catch {
      throw new ApiError(409, "rig_unavailable", "Rig folder is no longer available");
    }
    const { home } = this.#options;
    if (pathKey(home.platform, actualPath) !== pathKey(home.platform, rig.path)) {
      throw new ApiError(409, "rig_unavailable", "Rig folder changed; rebuild the index");
    }
    this.#checkFree(request);
    return this.#spawn(spec, { cwd: actualPath, rigUuid: request.rig });
  }

  #running(): RunningJob[] {
    return [...this.#active].flatMap((id) => this.#sessions.get(id) ?? []);
  }

  #spawn(
    spec: LaunchSpec,
    { cwd, rigUuid }: { readonly cwd: string; readonly rigUuid: string | null },
  ): Job {
    const { request } = spec;
    const { home, env, logger } = this.#options;
    if (this.#running().filter(({ waiting }) => !waiting).length >= MAX_RUNNING)
      throw new ApiError(409, "too_many_jobs", "Four shell jobs are already running");
    spec.check?.();

    const id = ulidSchema.parse(spec.id ?? this.#options.newJobId());
    const { file, args } = this.#options.rigCommand;
    this.#repo.insertShellJob({ id, rigUuid, op: request.op, args: spec.args });
    const isBuild = request.op === "build";
    // Saved before the process says so, so the app shows the build at once.
    if (isBuild)
      this.#builds.setBuildState(id, { state: "running", reason: null, continuesAt: null });
    let child: PtyProcess;
    let created = false;
    try {
      if (request.op === "revise" && request.args.note !== undefined) {
        // Share the creation sweep so a crash cannot strand a note.
        mkdirSync(home.layout.creating, { recursive: true, mode: 0o700 });
        mkdirSync(join(home.layout.creating, id), { mode: 0o700 });
        created = true;
        writeFileSync(this.#noteFile(id), JSON.stringify({ note: request.args.note }), {
          mode: 0o600,
          flag: "wx",
        });
      }
      child = this.#options.pty.spawn(file, [...args, ...spec.argv(cwd, id)], {
        cwd,
        env: {
          ...(env ?? process.env),
          LEARN_RIG_HOME: home.home.path,
          LEARN_RIG_SHELL_JOB: "1",
          TERM: "xterm-256color",
          FORCE_COLOR: "1",
        },
        ...(spec.terminal ?? { cols: 100, rows: 30 }),
      });
    } catch (error) {
      if (created) this.#removeNote(id);
      this.#repo.finishJob(id, {
        status: "failed",
        exitCode: null,
        endedAt: new Date(this.#options.clock()),
      });
      if (isBuild) this.#saveEndedBuild(id, "failed");
      logger.error(
        { jobId: id, reason: error instanceof Error ? error.name : "unknown" },
        "could not start job process",
      );
      throw new ApiError(500, "internal", "Unable to start the rig process");
    }

    let settle: () => void = () => {};
    const done = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const session: RunningJob = {
      id,
      request,
      rigUuid,
      process: child,
      tail: new JobTail(home.layout.jobs, id),
      output: new JobOutput(),
      log: new CompactLog(),
      content: undefined,
      waiting: false,
      subscribers: new Set(),
      done,
      settle,
      cancelled: false,
      exiting: false,
    };
    const { refreshSoon } = this.#options;
    if (refreshSoon && request.op !== "grade" && rigUuid !== null)
      session.content = new LiveContent(
        () => refreshSoon(rigUuid),
        () => this.#broadcast(session, { type: "content", rig: rigUuid }),
      );
    this.#sessions.set(id, session);
    this.#active.add(id);
    this.#own.add(id);
    this.#repo.markRunning(id);
    if (PARENTS.includes(request.op)) this.#follow({ id, op: request.op, rigUuid }, session);
    session.interval = setInterval(() => {
      session.polling ??= this.#poll(session).finally(() => {
        delete session.polling;
      });
    }, 250);
    session.interval.unref();
    const output = child.onData((data) => {
      session.output.append(data);
      this.#broadcast(session, { type: "output", data });
    });
    const exit = child.onExit(({ exitCode }) => {
      output.dispose();
      exit.dispose();
      void this.#finish(session, exitCode);
    });
    logger.debug({ jobId: id, op: request.op }, "job started");
    return this.require(id);
  }

  /** Refuses a job for a course that another one is using. */
  #checkFree(request: JobRequest | GradeJobRequest): void {
    // A grade reads the working tree and commits nothing: it neither waits nor blocks (D1).
    if (request.op === "grade") return;
    const others = this.#running()
      .filter(({ rigUuid, request: { op } }) => rigUuid === request.rig && op !== "grade")
      .map((other) => other.request);
    if (
      request.op === "build" &&
      (others.some(({ op }) => op === "build") || this.#lockHeld(request.rig, true))
    )
      throw new ApiError(409, "build_running", "This rig is already being built");
    // A build needs its course only while a part runs, and then holds the lock.
    if (others.some(({ op }) => op !== "build" || this.#lockHeld(request.rig, false)))
      throw new ApiError(409, "rig_busy", "A shell job is already running for this rig");
  }

  #liveness() {
    return {
      hostname: this.#options.hostname ?? hostname(),
      isAlive: this.#options.isAlive ?? processExists,
    };
  }

  #lockHeld(uuid: string, build: boolean): boolean {
    return rigLockHeld(this.#options.home.layout.locks, uuid, { ...this.#liveness(), build });
  }

  #liveJobs() {
    return jobLiveness({ locksDir: this.#options.home.layout.locks, ...this.#liveness() });
  }

  #broadcast({ subscribers }: Pick<RunningJob, "subscribers">, update: JobUpdate): void {
    for (const subscriber of subscribers) {
      try {
        subscriber(update);
      } catch {
        subscribers.delete(subscriber);
      }
    }
  }

  /** Follows the jobs inside a parent job. */
  #follow(
    parent: { readonly id: string; readonly op: string; readonly rigUuid: string | null },
    session?: RunningJob,
  ): void {
    const { home, logger, refreshSoon } = this.#options;
    const { id, op } = parent;
    let looked = false;
    const follower = new JobFollower({
      parent: {
        id,
        op,
        // A course that is being created gets its uuid on the way.
        get rigUuid() {
          return session?.rigUuid ?? parent.rigUuid;
        },
      },
      session: session !== undefined,
      jobsDir: home.layout.jobs,
      logger,
      reconcile: () => this.#importFresh(),
      childJobs: () => this.#repo.childJobs(id),
      liveJobs: () => this.#liveJobs(),
      claim: (child) => this.#own.add(child),
      release: (child) => this.#own.delete(child),
      saveChild: (child, events) => {
        saveJobLog(this.#options.db, child, events, this.#options.clock);
      },
      ...(refreshSoon ? { refreshSoon } : {}),
      onParentEvent: (event) => {
        // The import leaves the jobs of this server alone, so their state is saved here.
        if (!session || op !== "build" || event.type !== "build_state") return;
        session.waiting = event.state === "waiting";
        this.#builds.setBuildState(id, {
          state: event.state,
          reason: event.reason ?? null,
          continuesAt: event.continuesAt === undefined ? null : new Date(event.continuesAt),
        });
      },
      onChildCommit: () => {
        if (op !== "new") return;
        if (session) void this.#linkCourse(session);
        else if (!looked) {
          // Started by a terminal, or before this server: the import links it to its course.
          looked = true;
          void this.#findCourses(id);
        }
      },
      emit: (update) => this.#emit(id, update),
      onEnd: () => {
        this.#unfollow(parent, follower);
        void this.#importFresh().catch(() => {
          logger.warn({ jobId: id }, "could not import a job that ended");
        });
      },
    });
    this.#followers.set(id, follower);
    follower.start();
    if (op === "build" && !session)
      void readBuildControl(home.layout.builds, id).then((control) => {
        if (control && !this.#pauseAfterPart.has(id))
          this.#pauseAfterPart.set(id, control.pauseAfterPart);
      });
  }

  async #findCourses(jobId: string): Promise<void> {
    await this.#options.refreshAll?.().catch(() => {
      this.#options.logger.warn({ jobId }, "could not look for the new course");
    });
  }

  /** Names the course of the job that creates it, as soon as the course is in the catalog. */
  #linkCourse(session: RunningJob): Promise<void> {
    const { request, id } = session;
    if (request.op !== "new" || session.rigUuid !== null) return Promise.resolve();
    session.linking ??= (async () => {
      await this.#findCourses(id);
      const row = this.#options.findRigAt?.(join(request.library, request.id));
      if (!row) return;
      this.#repo.linkRig(id, row.uuid);
      session.rigUuid = row.uuid;
      this.#broadcast(session, { type: "status", job: this.require(id) });
    })()
      .catch(() => {
        this.#options.logger.warn({ jobId: id }, "could not link the new course");
      })
      .finally(() => {
        session.linking = undefined;
      });
    return session.linking;
  }

  #unfollow({ id, op }: { id: string; op: string }, follower: JobFollower): void {
    this.#followers.delete(id);
    if (op === "build") this.#histories.set(id, follower.history);
  }

  #emit(parent: string, update: FollowerUpdate): void {
    const subscribers = this.#watchers.get(parent);
    if (!subscribers) return;
    if (update.type !== "child") {
      this.#broadcast({ subscribers }, update);
      return;
    }
    const job = this.get(update.id, update.events);
    if (job) this.#broadcast({ subscribers }, { type: "child", job, events: update.events });
  }

  /** Saves how a build ended, when its process didn't say so. */
  #saveEndedBuild(id: string, status: Job["status"]): void {
    const stored = this.#builds.getBuild(id);
    const ended = endedBuildState(status);
    if (ended && (!stored || stored.state === "running" || stored.state === "waiting"))
      this.#builds.setBuildState(id, ended);
  }

  async #poll(session: RunningJob): Promise<void> {
    try {
      await session.tail.poll((event) => {
        const visible = session.log.add(event);
        if (visible) this.#broadcast(session, { type: "event", event: visible });
        session.content?.see(event);
      });
    } catch {
      this.#options.logger.warn({ jobId: session.id }, "could not read job log");
    }
  }

  async #finish(session: RunningJob, exitCode: number | null): Promise<void> {
    if (session.exiting) return;
    session.exiting = true;
    clearInterval(session.interval);
    clearTimeout(session.killTimer);
    const { id, request } = session;
    try {
      await session.polling;
      await this.#poll(session);
      const follower = this.#followers.get(id);
      if (follower) {
        await follower.stop({ drain: true });
        this.#unfollow({ id, op: request.op }, follower);
        // The jobs inside it have ended too, or lost their process with it.
        await this.#importFresh();
      }
      const summary = summarizeJobLog(session.log.events());
      const status =
        summary?.final?.status ??
        (session.cancelled ? "cancelled" : exitCode === 0 ? "succeeded" : "failed");
      // The course may have been saved in the moment before the end.
      await session.linking;
      if (session.rigUuid === null) await this.#linkCourse(session);
      if (
        session.rigUuid !== null &&
        request.op !== "grade" &&
        (summary?.commits.length || RELOAD_OPS.includes(request.op))
      ) {
        await this.#options.refresh(session.rigUuid).catch(() => {
          this.#options.logger.error({ jobId: id }, "could not refresh the catalog after the job");
        });
      }
      this.#repo.finishJob(id, {
        status,
        exitCode: summary?.final?.exitCode ?? exitCode,
        endedAt: summary?.final ? summary.endedAt : new Date(this.#options.clock()),
        ...(summary ? { summary } : {}),
      });
      if (request.op === "build") this.#saveEndedBuild(id, status);
      if (request.op === "revert" && status === "succeeded" && !request.flags?.dryRun) {
        this.#repo.linkRevert(request.args.job, id);
      }
      if (this.#options.onFinish !== undefined) {
        try {
          await this.#options.onFinish(this.require(id), request);
        } catch {
          this.#options.logger.error({ jobId: id }, "could not handle the job's end");
        }
      }
      this.#broadcast(session, { type: "status", job: this.require(id) });
    } catch {
      this.#options.logger.error({ jobId: id }, "could not finalize job");
    } finally {
      if (session.request.op === "revise" && session.request.args.note !== undefined)
        this.#removeNote(id);
      this.#active.delete(id);
      this.#own.delete(id);
      session.expiration = setTimeout(
        () => {
          this.#sessions.delete(id);
        },
        10 * 60 * 1000,
      );
      session.expiration.unref();
      session.settle();
    }
  }

  /** `events` are those of a job inside another one, when they are at hand. */
  get(id: string, events?: readonly JobLogEvent[]): Job | undefined {
    const row = this.#repo.getJob(id);
    if (!row) return undefined;
    const log = this.#sessions.get(id)?.log.events() ?? events ?? this.#followed(id);
    if (!log) return this.#serialize(row);
    const summary = summarizeJobLog(log);
    const commits =
      summary && !isFinalJob(row.status)
        ? [...new Map(summary.commits.map((commit) => [commit.sha, commit])).values()]
        : row.commits;
    return this.#serialize({ ...row, commits }, summary?.progress ?? emptyProgress());
  }

  #followed(id: string): readonly JobLogEvent[] | undefined {
    if (!this.#own.has(id)) return undefined;
    for (const follower of this.#followers.values()) {
      const child = follower.child();
      if (child?.id === id) return child.events;
    }
    return undefined;
  }

  #serialize(row: JobRecord, progress?: Job["progress"]): Job {
    const build = row.op === "build" ? this.#summary(row) : undefined;
    return {
      ...serialize({ ...row, decision: this.#decision(row) }, progress),
      ...(build ? { build } : {}),
    };
  }

  /** A job made of others has no commits, so theirs say whether it can be kept or undone. */
  #decision(row: JobRecord): Job["decision"] {
    if (row.decision !== null || !isUndoGroup(row.op) || !isFinalJob(row.status))
      return row.decision;
    const decisions = this.#repo
      .childJobs(row.id)
      .filter(
        ({ op, commits }) => commits.length > 0 && !(row.op === "build" && SETUP_OPS.includes(op)),
      )
      .map(({ decision }) => decision);
    if (decisions.length === 0) return null;
    if (decisions.includes("pending")) return "pending";
    return decisions.every((decision) => decision === "reverted") ? "reverted" : "kept";
  }

  #summary(job: JobRecord): BuildSummary | undefined {
    const { findRig, loadedRig } = this.#options;
    const { id, rigUuid, args } = job;
    if (rigUuid === null) return undefined;
    const follower = this.#followers.get(id);
    return summarizeBuild({
      job,
      stored: this.#builds.getBuild(id),
      latest: this.#builds.newestBuild(rigUuid) === id,
      pauseAfterPart: this.#pauseAfterPart.get(id) ?? args.pauseAfterPart === true,
      course: findRig(rigUuid),
      rig: loadedRig?.(rigUuid),
      children: () => this.#repo.childJobs(id),
      history: follower?.history ?? this.#histories.get(id),
      now: follower?.workNow(),
    });
  }

  #requireBuild(id: string): { job: JobRecord; summary: BuildSummary } {
    const job = this.#repo.getJob(id);
    const summary = job?.op === "build" ? this.#summary(job) : undefined;
    if (!job || !summary) throw new ApiError(404, "not_found", "Build not found");
    return { job, summary };
  }

  /** Share a recent import across task and build polls. Followers still request a fresh import. */
  async reconcileForPoll(): Promise<void> {
    if (performance.now() - this.#reconciledAt >= ACTIVE_RECONCILE_MS) await this.reconcile();
  }

  /** The newest build of a course, also when it has ended. */
  async latestBuild(rigUuid: string): Promise<BuildSummary | null> {
    await this.reconcileForPoll();
    const id = this.#builds.newestBuild(rigUuid);
    const job = id === undefined ? undefined : this.#repo.getJob(id);
    return (job && this.#summary(job)) ?? null;
  }

  /** What the newest build of a course couldn't write; `latestBuild` reads its logs first. */
  buildProblems(rigUuid: string): { failed: BuildProblem[]; skipped: BuildProblem[] } | undefined {
    const id = this.#builds.newestBuild(rigUuid);
    if (id === undefined) return undefined;
    return (this.#followers.get(id)?.history ?? this.#histories.get(id))?.problems();
  }

  /** The newest build of each course that runs, waits or is paused, in that order. */
  async activeBuilds(): Promise<BuildSummary[]> {
    await this.reconcileForPoll();
    const order = ["running", "waiting", "paused"];
    return this.#builds
      .listActiveBuilds()
      .flatMap(({ id }) => {
        const job = this.#repo.getJob(id);
        return (job && this.#summary(job)) ?? [];
      })
      .filter(
        ({ latest, state, progress }) =>
          latest &&
          order.includes(state) &&
          !(state === "paused" && progress?.unfinished === false),
      )
      .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (a.id < b.id ? 1 : -1));
  }

  async setPauseAfterPart(id: string, enabled: boolean): Promise<BuildSummary> {
    const { job } = this.#requireBuild(id);
    const { state } = currentBuildState(job.status, this.#builds.getBuild(id));
    if (
      (state !== "running" && state !== "waiting") ||
      !(await writeBuildControl(this.#options.home.layout.builds, id, { pauseAfterPart: enabled }))
    )
      throw new ApiError(409, "not_running", "This build isn't running");
    this.#pauseAfterPart.set(id, enabled);
    return this.#requireBuild(id).summary;
  }

  dismissBuild(id: string): BuildSummary {
    const { summary } = this.#requireBuild(id);
    if (summary.state !== "paused")
      throw new ApiError(409, "not_paused", "Only a paused build can be hidden");
    this.#builds.dismissBuild(id);
    return this.#requireBuild(id).summary;
  }

  require(id: string): Job {
    const job = this.get(id);
    if (!job) throw new ApiError(404, "not_found", "Job not found");
    return job;
  }

  list(options: Parameters<ReturnType<typeof createJobRepository>["listJobs"]>[0]): Job[] {
    return this.#repo.listJobs(options).map((row) => this.#serialize(row));
  }

  async snapshot(id: string): Promise<JobSnapshot | undefined> {
    const session = this.#sessions.get(id);
    if (session) {
      return {
        type: "snapshot",
        job: this.require(id),
        output: session.output.text(),
        truncated: session.output.truncated,
        events: session.log.events(),
      };
    }
    const job = this.get(id);
    if (!job) return undefined;
    const log = await readJobEvents(this.#options.home.layout.jobs, id);
    const events = compactEvents(log?.events.filter(({ jobId }) => jobId === id) ?? []);
    const progress = summarizeJobLog(events)?.progress;
    return {
      type: "snapshot",
      job: progress ? { ...job, progress } : job,
      output: "",
      truncated: false,
      events,
    };
  }

  /** Hears of the jobs inside a parent job, starting with the one that runs now. */
  watchChildren(id: string, receive: Subscriber): () => void {
    const watchers = this.#watchers.get(id) ?? new Set();
    this.#watchers.set(id, watchers);
    watchers.add(receive);
    const child = this.#followers.get(id)?.child();
    const job = child && this.get(child.id, child.events);
    if (job) receive({ type: "child", job, events: child.events });
    return () => {
      watchers.delete(receive);
      if (watchers.size === 0 && this.#watchers.get(id) === watchers) this.#watchers.delete(id);
    };
  }

  subscribe(id: string, receive: Subscriber): (() => void) | undefined {
    const session = this.#sessions.get(id);
    if (!session) return undefined;
    session.subscribers.add(receive);
    return () => session.subscribers.delete(receive);
  }

  write(id: string, data: string): boolean {
    const session = this.#sessions.get(id);
    if (!session || session.exiting) return false;
    session.process.write(data);
    return true;
  }

  resize(id: string, cols: number, rows: number): boolean {
    const session = this.#sessions.get(id);
    if (!session || session.exiting) return false;
    session.process.resize(cols, rows);
    return true;
  }

  cancel(id: string): Job {
    const current = this.require(id);
    const session = this.#sessions.get(id);
    if (!session || session.exiting || isFinalJob(current.status)) {
      throw new ApiError(409, "not_running", "This job has no running terminal");
    }
    if (session.cancelled) return current;
    session.cancelled = true;
    session.killTimer = setTimeout(() => {
      if (!session.exiting) this.#kill(session);
    }, 10_000);
    session.killTimer.unref();
    try {
      session.process.write("\x03");
    } catch {
      this.#kill(session);
    }
    return current;
  }

  #kill(session: RunningJob): void {
    try {
      session.process.kill();
    } catch {
      this.#options.logger.warn({ jobId: session.id }, "could not stop job process");
    }
  }

  acknowledge(id: string): Job {
    const { decision } = this.require(id);
    const reverting = [...this.#active].some((active) => {
      const request = this.#sessions.get(active)?.request;
      return request?.op === "revert" && request.args.job === id;
    });
    // Only the jobs with commits are pending, which for a group are the ones inside it.
    const inside = this.#repo.childJobs(id).map((child) => child.id);
    if (reverting || decision !== "pending" || !this.#repo.acknowledge(id, ...inside))
      throw new ApiError(409, "not_pending", "This job has no changes awaiting Keep");
    return this.require(id);
  }

  startRevert(id: string): Job {
    const target = this.require(id);
    if (!target.rigUuid) throw new ApiError(409, "not_pending", "The target job has no known rig");
    return this.start({ op: "revert", rig: target.rigUuid, args: { job: id } });
  }

  reconcile(): Promise<{ imported: number; skipped: number }> {
    if (this.#importing) return this.#importing;
    if (this.#closed) return Promise.resolve({ imported: 0, skipped: 0 });
    return this.#import();
  }

  /** Resolves after an import that started later than the call. */
  async #importFresh(): Promise<void> {
    await this.#importing?.catch(() => undefined);
    await (this.#importing ?? this.#import());
  }

  #import(): Promise<{ imported: number; skipped: number }> {
    const { db, home, clock, logger } = this.#options;
    this.#importing = importJobLogs(db, {
      jobsDir: home.layout.jobs,
      clock,
      live: () => this.#liveJobs(),
      activeShell: this.#own,
      warn: (id, reason) => logger.warn({ jobId: id, reason }, "job log import"),
    })
      .then(async (result) => {
        if (!this.#closed) this.#followNew();
        await this.#loadHistories();
        this.#reconciledAt = performance.now();
        return result;
      })
      .finally(() => {
        this.#importing = undefined;
      });
    return this.#importing;
  }

  #followNew(): void {
    for (const parent of this.#repo.runningJobs(PARENT_OPS))
      if (!this.#own.has(parent.id) && !this.#followers.has(parent.id)) this.#follow(parent);
  }

  /** Reads what the newest build of each course did, once, unless it was followed here. */
  async #loadHistories(): Promise<void> {
    const newest = this.#builds.newestBuilds();
    const ids = new Set(newest.map(({ id }) => id));
    for (const id of this.#histories.keys()) if (!ids.has(id)) this.#histories.delete(id);
    for (const { id, status } of newest) {
      if (!isFinalJob(status) || this.#histories.has(id) || this.#own.has(id)) continue;
      const history = new BuildHistory();
      this.#histories.set(id, history);
      const jobsDir = this.#options.home.layout.jobs;
      try {
        await new JobTail(jobsDir, id).poll((event) => history.addParent(event));
        const children = this.#repo.childJobs(id);
        const last = children.findLast((child) => phaseOf(child) !== undefined);
        for (const child of children)
          if (child === last || !history.isSettled(child.id))
            await new JobTail(jobsDir, child.id).poll((event) => history.addChild(child.id, event));
      } catch {
        this.#options.logger.warn({ jobId: id }, "could not read what a build did");
      }
    }
  }

  async stopAll(): Promise<void> {
    this.#closed = true;
    const active = [...this.#active].flatMap((id) => {
      const session = this.#sessions.get(id);
      return session ? [session] : [];
    });
    for (const session of active) if (!session.exiting) this.cancel(session.id);
    await Promise.race([
      Promise.all(active.map(({ done }) => done)),
      sleep(15_000, undefined, { ref: false }),
    ]);
    for (const session of active) {
      if (session.exiting) continue;
      this.#kill(session);
      await this.#finish(session, null);
    }
    await Promise.all(active.map(({ done }) => done));
    for (const [id, follower] of this.#followers) {
      this.#followers.delete(id);
      await follower.stop();
    }
    await this.#importing?.catch(() => undefined);
    for (const session of this.#sessions.values()) clearTimeout(session.expiration);
  }
}
