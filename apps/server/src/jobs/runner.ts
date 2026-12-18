import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import {
  type Job,
  type JobLogEvent,
  type JobRequest,
  jobRequestSchema,
  ulidSchema,
} from "@learn-rig/contract";
import {
  type CatalogRow,
  type Clock,
  createJobRepository,
  type HomeContext,
  importJobLogs,
  isFinalJob,
  type JobRecord,
  jobLiveness,
  type LearnerDatabase,
  pathKey,
  processExists,
  readJobEvents,
  summarizeJobLog,
} from "@learn-rig/store";
import { ApiError, validate } from "../errors.js";
import type { ServerLogger } from "../logger.js";
import { buildJobArgv } from "./argv.js";
import { JobOutput } from "./output.js";
import type { PtyFactory, PtyProcess } from "./pty.js";
import { JobTail } from "./tail.js";

export interface RigCommand {
  file: string;
  args: readonly string[];
}

export interface JobRunnerOptions {
  db: LearnerDatabase;
  home: HomeContext;
  rigCommand: RigCommand;
  pty: PtyFactory;
  clock: Clock;
  newJobId(): string;
  findRig(uuid: string): CatalogRow | undefined;
  refresh(uuid: string): Promise<void>;
  logger: ServerLogger;
  env?: NodeJS.ProcessEnv;
  hostname?: string;
  isAlive?: (pid: number) => boolean;
}

export type JobUpdate =
  | { type: "output"; data: string }
  | { type: "event"; event: JobLogEvent }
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
  request: JobRequest;
  process: PtyProcess;
  tail: JobTail;
  output: JobOutput;
  events: JobLogEvent[];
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

const emptyProgress = () => ({ tasksStarted: 0, tasksEnded: 0, costUsd: 0 });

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

export class JobRunner {
  readonly #options: JobRunnerOptions;
  readonly #repo: ReturnType<typeof createJobRepository>;
  readonly #sessions = new Map<string, RunningJob>();
  readonly #active = new Set<string>();
  #importing: Promise<{ imported: number; skipped: number }> | undefined;
  #closed = false;

  constructor(options: JobRunnerOptions) {
    this.#options = options;
    this.#repo = createJobRepository(options.db, options.clock);
  }

  start(input: unknown): Job {
    if (this.#closed) throw new ApiError(409, "not_running", "The server is shutting down");
    const request = validate(jobRequestSchema, input);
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
    const { home, env, logger } = this.#options;
    if (pathKey(home.platform, actualPath) !== pathKey(home.platform, rig.path)) {
      throw new ApiError(409, "rig_unavailable", "Rig folder changed; rebuild the index");
    }
    for (const id of this.#active) {
      if (this.#sessions.get(id)?.request.rig === request.rig) {
        throw new ApiError(409, "rig_busy", "A shell job is already running for this rig");
      }
    }
    if (this.#active.size >= 4)
      throw new ApiError(409, "too_many_jobs", "Four shell jobs are already running");
    if (request.op === "revert") {
      const target = this.#repo.getJob(request.args.job);
      if (!target || target.rigUuid !== request.rig || target.decision !== "pending") {
        throw new ApiError(
          409,
          "not_pending",
          "The target job has no pending changes for this rig",
        );
      }
    }

    const id = ulidSchema.parse(this.#options.newJobId());
    const { file, args } = this.#options.rigCommand;
    this.#repo.insertShellJob({
      id,
      rigUuid: request.rig,
      op: request.op,
      args: { ...request.args, ...(request.flags ? { flags: request.flags } : {}) },
    });
    let child: PtyProcess;
    try {
      child = this.#options.pty.spawn(file, [...args, ...buildJobArgv(request, actualPath, id)], {
        cwd: actualPath,
        env: {
          ...(env ?? process.env),
          LEARN_RIG_HOME: home.home.path,
          LEARN_RIG_SHELL_JOB: "1",
          TERM: "xterm-256color",
          FORCE_COLOR: "1",
        },
        ...(request.terminal ?? { cols: 100, rows: 30 }),
      });
    } catch (error) {
      this.#repo.finishJob(id, {
        status: "failed",
        exitCode: null,
        endedAt: new Date(this.#options.clock()),
      });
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
      process: child,
      tail: new JobTail(home.layout.jobs, id),
      output: new JobOutput(),
      events: [],
      subscribers: new Set(),
      done,
      settle,
      cancelled: false,
      exiting: false,
    };
    this.#sessions.set(id, session);
    this.#active.add(id);
    this.#repo.markRunning(id);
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

  #broadcast(session: RunningJob, update: JobUpdate): void {
    for (const subscriber of session.subscribers) {
      try {
        subscriber(update);
      } catch {
        session.subscribers.delete(subscriber);
      }
    }
  }

  async #poll(session: RunningJob): Promise<void> {
    try {
      await session.tail.poll((event) => {
        session.events.push(event);
        this.#broadcast(session, { type: "event", event });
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
      const summary = summarizeJobLog(session.events);
      const status =
        summary?.final?.status ??
        (session.cancelled ? "cancelled" : exitCode === 0 ? "succeeded" : "failed");
      if (summary?.commits.length || request.op === "review" || request.op === "approve") {
        await this.#options.refresh(request.rig).catch(() => {
          this.#options.logger.error({ jobId: id }, "could not refresh the catalog after the job");
        });
      }
      this.#repo.finishJob(id, {
        status,
        exitCode: summary?.final?.exitCode ?? exitCode,
        endedAt: summary?.final ? summary.endedAt : new Date(this.#options.clock()),
        ...(summary ? { summary } : {}),
      });
      if (request.op === "revert" && status === "succeeded" && !request.flags?.dryRun) {
        this.#repo.linkRevert(request.args.job, id);
      }
      this.#broadcast(session, { type: "status", job: this.require(id) });
    } catch {
      this.#options.logger.error({ jobId: id }, "could not finalize job");
    } finally {
      this.#active.delete(id);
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

  get(id: string): Job | undefined {
    const row = this.#repo.getJob(id);
    if (!row) return undefined;
    const session = this.#sessions.get(id);
    if (!session) return serialize(row);
    const summary = summarizeJobLog(session.events);
    const commits =
      summary && !isFinalJob(row.status)
        ? [...new Map(summary.commits.map((commit) => [commit.sha, commit])).values()]
        : row.commits;
    return serialize({ ...row, commits }, summary?.progress ?? emptyProgress());
  }

  require(id: string): Job {
    const job = this.get(id);
    if (!job) throw new ApiError(404, "not_found", "Job not found");
    return job;
  }

  list(options: Parameters<ReturnType<typeof createJobRepository>["listJobs"]>[0]): Job[] {
    return this.#repo.listJobs(options).map((row) => serialize(row));
  }

  async snapshot(id: string): Promise<JobSnapshot | undefined> {
    const session = this.#sessions.get(id);
    if (session) {
      return {
        type: "snapshot",
        job: this.require(id),
        output: session.output.text(),
        truncated: session.output.truncated,
        events: [...session.events],
      };
    }
    const job = this.get(id);
    if (!job) return undefined;
    const log = await readJobEvents(this.#options.home.layout.jobs, id);
    const events = log?.events.filter(({ jobId }) => jobId === id) ?? [];
    const progress = summarizeJobLog(events)?.progress;
    return {
      type: "snapshot",
      job: progress ? { ...job, progress } : job,
      output: "",
      truncated: false,
      events,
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
    this.require(id);
    const reverting = [...this.#active].some((active) => {
      const request = this.#sessions.get(active)?.request;
      return request?.op === "revert" && request.args.job === id;
    });
    if (reverting || !this.#repo.acknowledge(id))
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
    const { db, home, clock, logger } = this.#options;
    this.#importing = importJobLogs(db, {
      jobsDir: home.layout.jobs,
      clock,
      live: () =>
        jobLiveness({
          locksDir: home.layout.locks,
          hostname: this.#options.hostname ?? hostname(),
          isAlive: this.#options.isAlive ?? processExists,
        }),
      activeShell: this.#active,
      warn: (id, reason) => logger.warn({ jobId: id, reason }, "job log import"),
    }).finally(() => {
      this.#importing = undefined;
    });
    return this.#importing;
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
    await this.#importing?.catch(() => undefined);
    for (const session of this.#sessions.values()) clearTimeout(session.expiration);
  }
}
