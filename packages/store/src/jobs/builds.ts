import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { build, job, rig } from "../db/schema.js";
import {
  type BuildStatus,
  createJobRepository,
  type JobRecord,
  type JobRow,
  saveBuildState,
} from "./repo.js";

/** A build with the state its last log event gave it (FEAT-026). */
export interface BuildRecord extends BuildStatus {
  readonly id: string;
  readonly rigUuid: string | null;
  readonly rigId: string | null;
  readonly jobStatus: JobRow["status"];
  readonly dismissedAt: Date | null;
  readonly updatedAt: Date;
}

export function createBuildRepository(database: LearnerDatabase, clock: Clock) {
  const { db } = database;
  const jobs = createJobRepository(database, clock);
  const select = () =>
    db
      .select({
        id: build.jobId,
        rigUuid: job.rigUuid,
        rigId: rig.humanId,
        jobStatus: job.status,
        state: build.state,
        reason: build.reason,
        continuesAt: build.continuesAt,
        dismissedAt: build.dismissedAt,
        updatedAt: build.updatedAt,
      })
      .from(build)
      .innerJoin(job, eq(job.id, build.jobId))
      .leftJoin(rig, eq(rig.uuid, job.rigUuid));

  return {
    getBuild(id: string): BuildRecord | undefined {
      return select().where(eq(build.jobId, id)).get();
    },
    /** The newest build of each course, while it runs, waits, or is paused and not dismissed. */
    listActiveBuilds(): BuildRecord[] {
      const seen = new Set<string>();
      return select()
        .orderBy(desc(build.jobId))
        .all()
        .filter(({ id, rigUuid, state, dismissedAt }) => {
          const course = rigUuid ?? id;
          if (seen.has(course)) return false;
          seen.add(course);
          return (
            state === "running" ||
            state === "waiting" ||
            (state === "paused" && dismissedAt === null)
          );
        });
    },
    /** The jobs a build ran, oldest first. */
    listBuildChildren(id: string): JobRecord[] {
      return jobs.childJobs(id);
    },
    /** The newest build of a course, also when it never got as far as a state. */
    newestBuild(rigUuid: string): string | undefined {
      return db
        .select({ id: job.id })
        .from(job)
        .where(and(eq(job.rigUuid, rigUuid), eq(job.op, "build")))
        .orderBy(desc(job.id))
        .limit(1)
        .get()?.id;
    },
    /** The newest build of every course. */
    newestBuilds(): Pick<JobRow, "id" | "status">[] {
      const newest = new Map<string | null, Pick<JobRow, "id" | "status">>();
      for (const { rigUuid, ...row } of db
        .select({ id: job.id, status: job.status, rigUuid: job.rigUuid })
        .from(job)
        .where(and(eq(job.op, "build"), isNotNull(job.rigUuid)))
        .orderBy(job.id)
        .all())
        newest.set(rigUuid, row);
      return [...newest.values()];
    },
    setBuildState(id: string, status: BuildStatus): boolean {
      return saveBuildState(database, id, status, new Date(clock()));
    },
    /** Hides a paused build from `listActiveBuilds`; false for any other build. */
    dismissBuild(id: string): boolean {
      const now = new Date(clock());
      return (
        db
          .update(build)
          .set({ dismissedAt: now, updatedAt: now })
          .where(and(eq(build.jobId, id), eq(build.state, "paused"), isNull(build.dismissedAt)))
          .run().changes > 0
      );
    },
  };
}
