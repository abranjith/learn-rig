import { open, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type BuildProblem,
  type BuildReason,
  type BuildState,
  type JobLogEvent,
  parseJobLog,
} from "@learn-rig/contract";

/** The newest build of a course, read from its log, without the database. */
export interface LatestBuild {
  readonly id: string;
  readonly state: BuildState;
  readonly reason: BuildReason | null;
  readonly failed: readonly BuildProblem[];
  readonly skipped: readonly BuildProblem[];
}

const FIRST_LINE_BYTES = 64 * 1024;

async function firstEvent(path: string): Promise<JobLogEvent | undefined> {
  const file = await open(path, "r");
  try {
    const { buffer, bytesRead } = await file.read(
      Buffer.alloc(FIRST_LINE_BYTES),
      0,
      FIRST_LINE_BYTES,
      0,
    );
    const line = buffer.toString("utf8", 0, bytesRead).split("\n", 1)[0] ?? "";
    return parseJobLog(`${line}\n`).events[0];
  } finally {
    await file.close();
  }
}

/** Looks at the first line of each log, newest first, and reads only the build it finds. */
export async function latestBuild(
  jobsDir: string,
  rigUuid: string,
): Promise<LatestBuild | undefined> {
  const names = (await readdir(jobsDir).catch(() => [])).filter((name) => name.endsWith(".jsonl"));
  for (const name of names.sort().reverse()) {
    const path = join(jobsDir, name);
    const start = await firstEvent(path).catch(() => undefined);
    if (start?.type !== "job_start" || start.op !== "build" || start.rig.uuid !== rigUuid) continue;
    const { events } = parseJobLog(await readFile(path, "utf8"));
    const last = events.findLast((event) => event.type === "build_state");
    const parts = new Map(
      events.flatMap((event) => (event.type === "part_end" ? [[event.part, event] as const] : [])),
    );
    return {
      id: start.jobId,
      state: last?.state ?? "running",
      reason: last?.reason ?? null,
      failed: [...parts.values()].flatMap((part) => part.failed),
      skipped: [...parts.values()].flatMap((part) => part.skipped),
    };
  }
  return undefined;
}
