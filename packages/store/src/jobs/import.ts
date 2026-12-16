import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { type JobLogEvent, parseJobLog, ulidSchema } from "@learn-rig/contract";
import { and, eq } from "drizzle-orm";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { job, rig } from "../db/schema.js";
import { createJobRepository, isFinalJob, type JobCommit } from "./repo.js";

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
  const progress = { tasksStarted: 0, tasksEnded: 0, costUsd: 0 };
  let final: Extract<JobLogEvent, { type: "job_end" }> | undefined;
  const own = events.filter(({ jobId }) => jobId === start.jobId);
  for (const event of own) {
    switch (event.type) {
      case "commit":
        commits.push({
          sha: event.sha,
          scope: event.scope,
          committedAt: new Date(event.committedAt),
        });
        break;
      case "task_start":
        progress.tasksStarted++;
        break;
      case "task_end":
        progress.tasksEnded++;
        break;
      case "usage":
        progress.costUsd += event.costUsd ?? 0;
        break;
      case "job_end":
        final = event;
        break;
    }
  }
  if (final) progress.costUsd = final.costUsd;
  return {
    id: start.jobId,
    op: start.op,
    opVersion: start.opVersion,
    origin: start.origin,
    rigUuid: final?.rigUuid ?? start.rig.uuid,
    args: start.args,
    commits,
    progress,
    final,
    startedAt: new Date(own[0]?.at ?? start.at),
    endedAt: new Date(final?.at ?? own.at(-1)?.at ?? start.at),
  };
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
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith(".jsonl")) continue;
    const id = file.name.slice(0, -6);
    if (!ulidSchema.safeParse(id).success || activeShell?.has(id)) continue;
    const prior = repo.getJob(id);
    if (prior && isFinalJob(prior.status) && prior.rigUuid !== null) continue;
    const parsed = await readJobEvents(jobsDir, id);
    const summary = parsed && summarizeJobLog(parsed.events);
    if (!parsed || !summary || summary.id !== id || summary.op.length > 64) {
      skipped++;
      warn?.(id, "no valid job start");
      continue;
    }
    if (parsed.invalidLines.length > 0) warn?.(id, "some job log lines could not be read");
    const uuid = summary.rigUuid;
    const catalog = uuid
      ? db.select({ uuid: rig.uuid }).from(rig).where(eq(rig.uuid, uuid)).get()
      : undefined;
    if (prior && isFinalJob(prior.status) && !catalog) continue;
    const status = summary.final?.status ?? (running.has(id) ? "running" : "interrupted");
    const changed = repo.upsertImported(
      {
        id,
        op: summary.op,
        opVersion: summary.opVersion,
        origin: summary.origin,
        args: summary.args,
        rigUuid: catalog?.uuid ?? null,
        status,
        exitCode: summary.final?.exitCode ?? null,
        startedAt: summary.startedAt,
        endedAt: status === "running" ? null : summary.endedAt,
        createdAt: new Date(clock()),
      },
      summary.commits,
    );
    if (changed) imported++;
  }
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
