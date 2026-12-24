import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { type JobLogEvent, parseJobLog, ulidSchema } from "@learn-rig/contract";
import { and, eq } from "drizzle-orm";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { build, job, rig } from "../db/schema.js";
import {
  type BuildStatus,
  createJobRepository,
  INTERRUPTED_BUILD,
  isFinalJob,
  type JobCommit,
  saveBuildState,
} from "./repo.js";

export async function readJobEvents(jobsDir: string, id: string) {
  if (!ulidSchema.safeParse(id).success) return undefined;
  try {
    return parseJobLog(await readFile(join(jobsDir, `${id}.jsonl`), "utf8"));
  } catch {
    return undefined;
  }
}

export function summarizeJobLog(events: readonly JobLogEvent[]) {
  const start = events.find((event) => event.type === "job_start");
  if (!start) return undefined;
  const commits: JobCommit[] = [];
  let planned: number | undefined;
  const seen = new Set<string>();
  const started = new Set<string>();
  const ended = new Set<string>();
  let costUsd = 0;
  let buildStatus: BuildStatus | undefined;
  let final: Extract<JobLogEvent, { type: "job_end" }> | undefined;
  const own = events.filter(({ jobId }) => jobId === start.jobId);
  for (const event of own) {
    switch (event.type) {
      case "job_plan":
        planned = event.tasks.length;
        break;
      case "commit":
        commits.push({
          sha: event.sha,
          scope: event.scope,
          committedAt: new Date(event.committedAt),
        });
        break;
      case "task_start":
        seen.add(event.taskId);
        started.add(event.taskId);
        break;
      case "task_end":
        seen.add(event.taskId);
        ended.add(event.taskId);
        break;
      case "usage":
        costUsd += event.costUsd ?? 0;
        break;
      case "build_state":
        buildStatus = {
          state: event.state,
          reason: event.reason ?? null,
          continuesAt: event.continuesAt === undefined ? null : new Date(event.continuesAt),
        };
        break;
      case "job_end":
        final = event;
        break;
    }
  }
  const progress = {
    // Logs written before `job_plan` existed only show the tasks that started or ended.
    tasksPlanned: planned ?? seen.size,
    tasksStarted: started.size,
    tasksEnded: ended.size,
    costUsd: final?.costUsd ?? costUsd,
  };
  return {
    id: start.jobId,
    op: start.op,
    opVersion: start.opVersion,
    origin: start.origin,
    parent: start.parent,
    rigUuid: final?.rigUuid ?? start.rig.uuid,
    args: start.args,
    commits,
    progress,
    final,
    /** The last state of a build; undefined for other jobs. */
    build: buildStatus,
    startedAt: new Date(own[0]?.at ?? start.at),
    endedAt: new Date(final?.at ?? own.at(-1)?.at ?? start.at),
  };
}

/** Updates a known job from its events, for a reader that follows its log instead of importing. */
export function saveJobLog(
  database: LearnerDatabase,
  id: string,
  events: readonly JobLogEvent[],
  clock: Clock,
): boolean {
  const repo = createJobRepository(database, clock);
  const row = repo.getJob(id);
  const summary = summarizeJobLog(events);
  if (!row || summary?.id !== id) return false;
  const { rigId: _rigId, commits: _commits, ...prior } = row;
  return repo.upsertImported(
    {
      ...prior,
      status: summary.final?.status ?? "running",
      exitCode: summary.final?.exitCode ?? null,
      startedAt: summary.startedAt,
      endedAt: summary.final ? summary.endedAt : null,
    },
    summary.commits,
  );
}

export async function importJobLogs(
  database: LearnerDatabase,
  {
    jobsDir,
    live,
    clock,
    activeShell,
    warn,
  }: {
    jobsDir: string;
    live: ReadonlySet<string> | (() => Promise<ReadonlySet<string>>);
    clock: Clock;
    activeShell?: ReadonlySet<string>;
    warn?: (id: string, reason: string) => void;
  },
): Promise<{ imported: number; skipped: number }> {
  const repo = createJobRepository(database, clock);
  const { db } = database;
  let imported = 0;
  let skipped = 0;
  const files = await readdir(jobsDir, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  // A new CLI job acquires its lock before writing its first event.
  const running = typeof live === "function" ? await live() : live;
  // Ids sort by start time, so a parent is imported before its children.
  const ids = files
    .filter((file) => file.isFile() && file.name.endsWith(".jsonl"))
    .map((file) => file.name.slice(0, -6))
    .filter((id) => ulidSchema.safeParse(id).success)
    .sort();
  const added = new Set<string>();
  for (const id of ids) {
    if (activeShell?.has(id)) continue;
    const prior = repo.getJob(id);
    // A build the server ran itself may have ended before its state was saved.
    const stateMissing =
      prior?.op === "build" &&
      !db.select({ id: build.jobId }).from(build).where(eq(build.jobId, id)).get();
    if (prior && isFinalJob(prior.status) && prior.rigUuid !== null && !stateMissing) continue;
    const parsed = await readJobEvents(jobsDir, id);
    const summary = parsed && summarizeJobLog(parsed.events);
    if (!parsed || !summary || summary.id !== id || summary.op.length > 64) {
      skipped++;
      // A job that could not start says only why. That is no fault of the log.
      const refused =
        parsed !== undefined &&
        parsed.events.length > 0 &&
        parsed.events.every((event) => event.type === "job_problem");
      if (!refused) warn?.(id, "no valid job start");
      continue;
    }
    if (parsed.invalidLines.length > 0) warn?.(id, "some job log lines could not be read");
    const uuid = summary.rigUuid;
    const catalog = uuid
      ? db.select({ uuid: rig.uuid }).from(rig).where(eq(rig.uuid, uuid)).get()
      : undefined;
    if (prior && isFinalJob(prior.status) && !catalog && !stateMissing) continue;
    const status = summary.final?.status ?? (running.has(id) ? "running" : "interrupted");
    const changed = repo.upsertImported(
      {
        id,
        op: summary.op,
        opVersion: summary.opVersion,
        origin: summary.origin,
        // The app keeps less of a new course's arguments than the log does.
        args: prior?.op === "new" && prior.origin === "shell" ? prior.args : summary.args,
        rigUuid: catalog?.uuid ?? null,
        parentJobId:
          summary.parent !== undefined && repo.canBeParent(summary.parent, id)
            ? summary.parent
            : null,
        status,
        exitCode: summary.final?.exitCode ?? null,
        startedAt: summary.startedAt,
        endedAt: status === "running" ? null : summary.endedAt,
        createdAt: new Date(clock()),
      },
      summary.commits,
    );
    const buildStatus = status === "interrupted" ? INTERRUPTED_BUILD : summary.build;
    const moved =
      buildStatus !== undefined && saveBuildState(database, id, buildStatus, new Date(clock()));
    if (changed || moved) imported++;
    if (!prior) added.add(id);
  }
  // A parent's log can appear after its children were imported. Only then are their logs read
  // again: they are the jobs without a parent that started after it.
  const [oldest] = added;
  for (const id of oldest === undefined ? [] : ids.filter((id) => id > oldest)) {
    if (added.has(id) || repo.getJob(id)?.parentJobId !== null) continue;
    const parent = summarizeJobLog((await readJobEvents(jobsDir, id))?.events ?? [])?.parent;
    if (parent !== undefined && added.has(parent) && repo.linkParent(id, parent)) imported++;
  }
  // A creation that was cut short never names its course, but the jobs inside it do.
  repo.linkCreated();
  repo.interruptMissing(new Set([...running, ...(activeShell ?? [])]));
  const reverts = db
    .select()
    .from(job)
    .where(and(eq(job.op, "revert"), eq(job.status, "succeeded")))
    .orderBy(job.endedAt, job.id)
    .all();
  for (const row of reverts) {
    const target = ulidSchema.safeParse(row.args.job);
    if (target.success) repo.linkRevert(target.data, row.id);
  }
  return { imported, skipped };
}
