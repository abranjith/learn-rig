import { BUILD_SETUP_OPS, type BuildReason, type BuildState } from "@learn-rig/contract";
import { and, asc, desc, eq, inArray, isNull, lt, notInArray, or } from "drizzle-orm";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { build, job, jobCommit, rig } from "../db/schema.js";

export type JobRow = typeof job.$inferSelect;
export type JobCommit = Pick<typeof jobCommit.$inferSelect, "sha" | "scope" | "committedAt">;
export type JobRecord = JobRow & { rigId: string | null; commits: JobCommit[] };
export type FinalJobStatus = Exclude<JobRow["status"], "queued" | "running">;
export const RUNNING_JOB_STATUSES = ["queued", "running"] as const;

export function isFinalJob(status: JobRow["status"]): status is FinalJobStatus {
  return status !== "queued" && status !== "running";
}

export interface BuildStatus {
  readonly state: BuildState;
  readonly reason: BuildReason | null;
  readonly continuesAt: Date | null;
}

/** Saves where a build stands; false when the job isn't a build or nothing changed. */
export function saveBuildState(
  { db }: LearnerDatabase,
  id: string,
  { state, reason, continuesAt }: BuildStatus,
  updatedAt: Date,
): boolean {
  if (db.select({ op: job.op }).from(job).where(eq(job.id, id)).get()?.op !== "build") return false;
  const prior = db.select().from(build).where(eq(build.jobId, id)).get();
  const until = state === "waiting" ? continuesAt : null;
  if (
    prior?.state === state &&
    prior.reason === reason &&
    prior.continuesAt?.getTime() === until?.getTime()
  )
    return false;
  const row = {
    state,
    reason,
    continuesAt: until,
    dismissedAt: state === "paused" ? (prior?.dismissedAt ?? null) : null,
    updatedAt,
  };
  db.insert(build)
    .values({ jobId: id, ...row })
    .onConflictDoUpdate({ target: build.jobId, set: row })
    .run();
  return true;
}

/** A build whose process ended without a last event. */
export const INTERRUPTED_BUILD: BuildStatus = {
  state: "stopped",
  reason: "interrupted",
  continuesAt: null,
};

/** Jobs whose own children are undone together with them. They have no commits themselves. */
export const isUndoGroup = (op: string) => op === "build" || op === "revise";

export function createJobRepository(database: LearnerDatabase, clock: Clock) {
  const { db, sqlite } = database;
  const current = () => new Date(clock());
  const commitsFor = (id: string) =>
    db
      .select({
        sha: jobCommit.sha,
        scope: jobCommit.scope,
        committedAt: jobCommit.committedAt,
      })
      .from(jobCommit)
      .where(eq(jobCommit.jobId, id))
      .orderBy(jobCommit.seq)
      .all();
  const select = () =>
    db.select({ job, rigId: rig.humanId }).from(job).leftJoin(rig, eq(rig.uuid, job.rigUuid));

  function replaceCommits(id: string, commits: readonly JobCommit[]): void {
    db.delete(jobCommit).where(eq(jobCommit.jobId, id)).run();
    const unique = new Map(commits.map((commit) => [commit.sha, commit]));
    for (const [index, commit] of [...unique.values()].entries()) {
      db.insert(jobCommit)
        .values({ ...commit, jobId: id, seq: index + 1 })
        .run();
    }
  }

  function linkRevert(target: string, revertId: string): boolean {
    if (target === revertId) return false;
    const own = db.select().from(job).where(eq(job.id, revertId)).get();
    const undone = db.select().from(job).where(eq(job.id, target)).get();
    if (
      !own ||
      !undone ||
      own.op !== "revert" ||
      own.status !== "succeeded" ||
      (own.rigUuid !== null && undone.rigUuid !== null && own.rigUuid !== undone.rigUuid) ||
      undone.decision === "reverted"
    )
      return false;
    const group = isUndoGroup(undone.op) && undone.decision === null && isFinalJob(undone.status);
    if (undone.decision === null && !group) return false;
    const reverted = {
      decision: "reverted",
      revertJobId: revertId,
      decidedAt: own.endedAt ?? current(),
      updatedAt: current(),
    } as const;
    return sqlite.transaction(() => {
      if (group) {
        db.update(job)
          .set(reverted)
          .where(
            and(
              eq(job.parentJobId, target),
              inArray(job.decision, ["pending", "kept"]),
              // The approval and the raised range of a build stay.
              undone.op === "build" ? notInArray(job.op, [...BUILD_SETUP_OPS]) : undefined,
            ),
          )
          .run();
      }
      return db.update(job).set(reverted).where(eq(job.id, target)).run().changes > 0;
    })();
  }

  function canBeParent(parent: string, child: string): boolean {
    if (parent === child) return false;
    const row = db.select({ of: job.parentJobId }).from(job).where(eq(job.id, parent)).get();
    return row !== undefined && row.of === null;
  }

  return {
    getJob(id: string): JobRecord | undefined {
      const row = select().where(eq(job.id, id)).get();
      return row && { ...row.job, rigId: row.rigId, commits: commitsFor(id) };
    },
    /** Newest first. Without `parent`, only jobs that belong to no other job. */
    listJobs({
      rigUuid,
      op,
      parent,
      limit,
      before,
    }: {
      rigUuid?: string;
      op?: string;
      parent?: string;
      limit: number;
      before?: string;
    }): JobRecord[] {
      let cursor: { createdAt: Date } | undefined;
      if (before) {
        cursor = db.select({ createdAt: job.createdAt }).from(job).where(eq(job.id, before)).get();
        if (!cursor) return [];
      }
      return select()
        .where(
          and(
            rigUuid === undefined ? undefined : eq(job.rigUuid, rigUuid),
            op === undefined ? undefined : eq(job.op, op),
            parent === undefined ? isNull(job.parentJobId) : eq(job.parentJobId, parent),
            cursor && before ? orBefore(cursor.createdAt, before) : undefined,
          ),
        )
        .orderBy(desc(job.createdAt), desc(job.id))
        .limit(limit)
        .all()
        .map(({ job, rigId }) => ({ ...job, rigId, commits: commitsFor(job.id) }));
    },
    /** The jobs inside this one, oldest first. */
    childJobs(parent: string): JobRecord[] {
      return select()
        .where(eq(job.parentJobId, parent))
        .orderBy(asc(job.id))
        .all()
        .map(({ job, rigId }) => ({ ...job, rigId, commits: commitsFor(job.id) }));
    },
    /** Running jobs of these kinds that belong to no other job. */
    runningJobs(ops: readonly string[]): Pick<JobRow, "id" | "op" | "rigUuid">[] {
      return db
        .select({ id: job.id, op: job.op, rigUuid: job.rigUuid })
        .from(job)
        .where(and(eq(job.status, "running"), inArray(job.op, [...ops]), isNull(job.parentJobId)))
        .all();
    },
    insertShellJob(input: Pick<JobRow, "id" | "op" | "rigUuid" | "args">): void {
      const now = current();
      db.insert(job)
        .values({ ...input, origin: "shell", createdAt: now, updatedAt: now })
        .run();
    },
    markRunning(id: string): void {
      const now = current();
      db.update(job)
        .set({ status: "running", startedAt: now, updatedAt: now })
        .where(and(eq(job.id, id), eq(job.status, "queued")))
        .run();
    },
    finishJob(
      id: string,
      finish: {
        status: FinalJobStatus;
        exitCode: number | null;
        endedAt: Date;
        summary?: { commits: readonly JobCommit[]; opVersion: string };
      },
    ): void {
      sqlite.transaction(() => {
        const { status, exitCode, endedAt, summary } = finish;
        const result = db
          .update(job)
          .set({
            status,
            exitCode,
            endedAt,
            updatedAt: current(),
            opVersion: summary?.opVersion,
            decision: summary?.commits.length ? "pending" : null,
          })
          .where(and(eq(job.id, id), inArray(job.status, RUNNING_JOB_STATUSES)))
          .run();
        if (result.changes && summary) replaceCommits(id, summary.commits);
      })();
    },
    /** Keeps the pending changes of these jobs; false when none had any. */
    acknowledge(...ids: string[]): boolean {
      const now = current();
      return (
        db
          .update(job)
          .set({ decision: "kept", decidedAt: now, updatedAt: now })
          .where(and(inArray(job.id, ids), eq(job.decision, "pending")))
          .run().changes > 0
      );
    },
    linkRevert,
    upsertImported(
      input: Omit<JobRow, "decision" | "decidedAt" | "revertJobId" | "updatedAt">,
      commits: JobCommit[],
    ): boolean {
      return sqlite.transaction(() => {
        const prior = db.select().from(job).where(eq(job.id, input.id)).get();
        if (prior && isFinalJob(prior.status)) {
          if (prior.rigUuid === null && input.rigUuid !== null) {
            db.update(job)
              .set({ rigUuid: input.rigUuid, updatedAt: current() })
              .where(eq(job.id, input.id))
              .run();
            return true;
          }
          return false;
        }
        if (
          prior &&
          prior.status === input.status &&
          prior.rigUuid === input.rigUuid &&
          prior.startedAt?.getTime() === input.startedAt?.getTime() &&
          prior.opVersion === input.opVersion &&
          prior.op === input.op &&
          prior.origin === input.origin &&
          prior.parentJobId === input.parentJobId &&
          JSON.stringify(prior.args) === JSON.stringify(input.args) &&
          JSON.stringify(commitsFor(input.id)) === JSON.stringify(commits)
        )
          return false;
        const decision = isFinalJob(input.status) && commits.length ? "pending" : null;
        const row = {
          ...input,
          createdAt: prior?.createdAt ?? input.createdAt,
          decision,
          updatedAt: current(),
        } as const;
        db.insert(job).values(row).onConflictDoUpdate({ target: job.id, set: row }).run();
        replaceCommits(input.id, commits);
        return true;
      })();
    },
    /** Sets a job's parent when it has none. One level only: a child never has children. */
    linkParent(id: string, parent: string): boolean {
      if (!canBeParent(parent, id)) return false;
      return (
        db
          .update(job)
          .set({ parentJobId: parent, updatedAt: current() })
          .where(and(eq(job.id, id), isNull(job.parentJobId)))
          .run().changes > 0
      );
    },
    canBeParent,
    /** Names the course of a job that started before the course existed. */
    linkRig(id: string, rigUuid: string): boolean {
      return (
        db
          .update(job)
          .set({ rigUuid, updatedAt: current() })
          .where(and(eq(job.id, id), isNull(job.rigUuid)))
          .run().changes > 0
      );
    },
    /** Gives each `new` job without a course the course that the jobs inside it name. */
    linkCreated(): void {
      sqlite
        .prepare(`
          UPDATE job SET updated_at = @now, rig_uuid = (
            SELECT child.rig_uuid FROM job AS child
            WHERE child.parent_job_id = job.id AND child.rig_uuid IS NOT NULL LIMIT 1
          )
          WHERE op = 'new' AND rig_uuid IS NULL AND EXISTS (
            SELECT 1 FROM job AS child
            WHERE child.parent_job_id = job.id AND child.rig_uuid IS NOT NULL
          )
        `)
        .run({ now: current().getTime() });
    },
    interruptMissing(live: ReadonlySet<string>): void {
      for (const row of db
        .select({ id: job.id })
        .from(job)
        .where(inArray(job.status, RUNNING_JOB_STATUSES))
        .all()) {
        if (!live.has(row.id)) {
          const now = current();
          db.update(job)
            .set({
              status: "interrupted",
              endedAt: now,
              updatedAt: now,
              decision: commitsFor(row.id).length ? "pending" : null,
            })
            .where(eq(job.id, row.id))
            .run();
          saveBuildState(database, row.id, INTERRUPTED_BUILD, now);
        }
      }
    },
  };
}

function orBefore(createdAt: Date, id: string) {
  return or(lt(job.createdAt, createdAt), and(eq(job.createdAt, createdAt), lt(job.id, id)));
}
