import {
  initialWorkState,
  type JobLogEvent,
  reduceWork,
  type WorkNow,
  type WorkState,
  workNow,
} from "@learn-rig/contract";
import { isFinalJob, type JobRecord } from "@learn-rig/store";
import { BuildHistory } from "../builds/history.js";
import type { ServerLogger } from "../logger.js";
import { CompactLog } from "./compact.js";
import { LiveContent } from "./live-content.js";
import { JobTail } from "./tail.js";

/** Commands that run as one job made of other jobs. A parent has the name of its command. */
export const PARENT_OPS = ["build", "new", "revise"] as const;

const POLL_MS = 250;
const FIND_MS = 2000;
const FIND_WHILE_WAITING_MS = 5000;
const LIVENESS_MS = 5000;

export type FollowerUpdate =
  | { type: "child"; id: string; events: readonly JobLogEvent[] }
  | { type: "event"; event: JobLogEvent }
  | { type: "content"; rig: string };

export interface JobFollowerOptions {
  readonly parent: { readonly id: string; readonly op: string; readonly rigUuid: string | null };
  /** True for a job of this server: its own process says when it ends. */
  readonly session: boolean;
  readonly jobsDir: string;
  readonly logger: ServerLogger;
  /** Reads job logs that appeared since. Resolves after an import that started after the call. */
  reconcile(): Promise<unknown>;
  /** The jobs of the parent, oldest first. */
  childJobs(): readonly JobRecord[];
  /** Ids of the jobs whose process still runs. */
  liveJobs(): Promise<ReadonlySet<string>>;
  /** Keeps the import away from a job while it is followed here. */
  claim(child: string): void;
  release(child: string): void;
  /** Stores what the log of a child says so far. */
  saveChild(id: string, events: readonly JobLogEvent[]): void;
  refreshSoon?(uuid: string): Promise<void>;
  onParentEvent?(event: JobLogEvent): void;
  /** A job inside the parent has saved something. */
  onChildCommit?(): void;
  emit(update: FollowerUpdate): void;
  /** The parent has ended or lost its process. Not called for a job of this server. */
  onEnd(): void;
  /** Milliseconds, only ever growing. */
  now?: () => number;
}

interface FollowedChild {
  readonly id: string;
  readonly tail: JobTail;
  readonly log: CompactLog;
  readonly content: LiveContent | undefined;
  work: WorkState;
  ended: boolean;
}

/**
 * Follows the jobs inside a parent job through their logs, wherever the parent was started. It
 * only reads: whatever goes wrong here, the parent goes on.
 */
export class JobFollower {
  readonly #options: JobFollowerOptions;
  readonly #tail: JobTail;
  readonly #now: () => number;
  readonly #seen = new Set<string>();
  readonly history = new BuildHistory();
  #child: FollowedChild | undefined;
  #waiting = false;
  #parentEnded = false;
  #findAt = 0;
  #checkAt: number;
  #interval: NodeJS.Timeout | undefined;
  #ticking: Promise<void> | undefined;
  #stopped = false;
  #warned = false;

  constructor(options: JobFollowerOptions) {
    this.#options = options;
    this.#tail = new JobTail(options.jobsDir, options.parent.id);
    this.#now = options.now ?? (() => performance.now());
    this.#checkAt = this.#now() + LIVENESS_MS;
  }

  start(): void {
    const { parent, logger } = this.#options;
    logger.debug({ jobId: parent.id, op: parent.op }, "following a job");
    this.#interval = setInterval(() => void this.tick(), POLL_MS);
    this.#interval.unref();
    void this.tick();
  }

  /** The job that runs now, with its events as clients get them. */
  child(): { id: string; events: JobLogEvent[] } | undefined {
    return this.#child && { id: this.#child.id, events: this.#child.log.events() };
  }

  workNow(): WorkNow | undefined {
    return this.#child && workNow(this.#child.work);
  }

  /** One look at the logs. Calls during a look share it. */
  tick(): Promise<void> {
    this.#ticking ??= this.#look()
      .then(
        () => {
          this.#warned = false;
        },
        () => {
          if (!this.#warned)
            this.#options.logger.warn({ jobId: this.#options.parent.id }, "could not follow a job");
          this.#warned = true;
        },
      )
      .finally(() => {
        this.#ticking = undefined;
      });
    return this.#ticking;
  }

  /** Reads what is left in the logs, then stops. */
  async stop({ drain = false } = {}): Promise<void> {
    clearInterval(this.#interval);
    await this.#ticking;
    if (drain && !this.#stopped) {
      this.#findAt = 0;
      await this.tick();
    }
    this.#stop();
  }

  #stop(): void {
    if (this.#stopped) return;
    this.#stopped = true;
    clearInterval(this.#interval);
    if (this.#child) this.#options.release(this.#child.id);
    this.#child = undefined;
    const { parent, logger } = this.#options;
    logger.debug({ jobId: parent.id, op: parent.op }, "no longer following a job");
  }

  async #look(): Promise<void> {
    if (this.#stopped) return;
    await this.#tail.poll((event) => this.#parentEvent(event));
    if (this.#child) await this.#readChild(this.#child);
    if (!this.#child && this.#now() >= this.#findAt) await this.#find();
    if (this.#now() >= this.#checkAt) {
      this.#checkAt = this.#now() + LIVENESS_MS;
      await this.#checkAlive();
    }
    if (this.#parentEnded && !this.#options.session) this.#end();
  }

  #end(): void {
    if (this.#stopped) return;
    this.#stop();
    this.#options.onEnd();
  }

  #parentEvent(event: JobLogEvent): void {
    this.history.addParent(event);
    // A part has just started or ended, so there is something to find at once.
    if (event.type === "part_start" || event.type === "part_end") this.#findAt = 0;
    if (event.type === "build_state") {
      this.#waiting = event.state === "waiting";
      this.#findAt = 0;
    }
    if (event.type === "job_end") this.#parentEnded = true;
    this.#options.onParentEvent?.(event);
  }

  async #find(): Promise<void> {
    await this.#options.reconcile();
    this.#findAt = this.#now() + (this.#waiting ? FIND_WHILE_WAITING_MS : FIND_MS);
    for (const job of this.#options.childJobs()) {
      if (this.#seen.has(job.id)) continue;
      this.#seen.add(job.id);
      if (!isFinalJob(job.status)) {
        await this.#follow(job);
        return;
      }
      await new JobTail(this.#options.jobsDir, job.id).poll((event) =>
        this.history.addChild(job.id, event),
      );
      // It ran between two looks, so nobody has reloaded the course for it.
      const uuid = job.rigUuid ?? this.#options.parent.rigUuid;
      if (job.commits.length > 0) this.#options.onChildCommit?.();
      if (job.commits.length > 0 && uuid !== null)
        void this.#options
          .refreshSoon?.(uuid)
          .then(() => this.#options.emit({ type: "content", rig: uuid }))
          .catch(() => undefined);
    }
  }

  async #follow(job: JobRecord): Promise<void> {
    const { claim, emit, refreshSoon, jobsDir, parent } = this.#options;
    const uuid = job.rigUuid ?? parent.rigUuid;
    claim(job.id);
    const child: FollowedChild = {
      id: job.id,
      tail: new JobTail(jobsDir, job.id),
      log: new CompactLog(),
      content:
        uuid === null || refreshSoon === undefined
          ? undefined
          : new LiveContent(
              () => refreshSoon(uuid),
              () => emit({ type: "content", rig: uuid }),
            ),
      work: initialWorkState,
      ended: false,
    };
    this.#child = child;
    await this.#readChild(child, true);
  }

  async #readChild(child: FollowedChild, first = false): Promise<void> {
    let committed = false;
    await child.tail.poll((event) => {
      child.work = reduceWork(child.work, event);
      this.history.addChild(child.id, event);
      const visible = child.log.add(event);
      child.content?.see(event);
      if (event.type === "commit") committed = true;
      if (event.type === "job_end") child.ended = true;
      if (visible && !first) this.#options.emit({ type: "event", event: visible });
    });
    if (committed || child.ended) this.#options.saveChild(child.id, child.log.events());
    if (committed) this.#options.onChildCommit?.();
    if (child.ended) {
      this.#dropChild(child);
      this.#findAt = 0;
    }
    // The events of the first look come with the job; the last message has its final status.
    if (first || child.ended)
      this.#options.emit({ type: "child", id: child.id, events: child.log.events() });
  }

  #dropChild(child: FollowedChild): void {
    if (this.#child === child) this.#child = undefined;
    this.#options.release(child.id);
  }

  async #checkAlive(): Promise<void> {
    const live = await this.#options.liveJobs();
    if (!this.#options.session && !live.has(this.#options.parent.id)) {
      // Its last events may have been written after this look read the log.
      await this.#tail.poll((event) => this.#parentEvent(event));
      if (this.#child) await this.#readChild(this.#child);
      this.#end();
      return;
    }
    const child = this.#child;
    if (!child || live.has(child.id)) return;
    await this.#readChild(child);
    if (this.#child !== child) return;
    // Its process ended without a last event; the import marks it interrupted.
    this.#dropChild(child);
    await this.#options.reconcile();
    this.#options.emit({ type: "child", id: child.id, events: child.log.events() });
  }
}
