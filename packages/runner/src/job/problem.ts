import type { JobProblemCode } from "@learn-rig/contract";
import { createJobLog } from "./log.js";

/** Why a job could not start. `items` holds page addresses or source ids, never answers. */
export interface JobProblem {
  readonly code: JobProblemCode;
  readonly items?: readonly string[];
}

/** Leaves the job log of a job that could not start: one event that says why. */
export function writeJobProblem(jobsDir: string, jobId: string, problem: JobProblem): void {
  const log = createJobLog(jobsDir, jobId);
  try {
    log.write({
      type: "job_problem",
      code: problem.code,
      ...(problem.items === undefined || problem.items.length === 0
        ? {}
        : { items: problem.items.slice(0, 20).map((item) => item.slice(0, 2000)) }),
    });
  } finally {
    log.close();
  }
}
