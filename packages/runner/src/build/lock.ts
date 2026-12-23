import { join } from "node:path";
import { acquireLock, LockHeldError } from "../locks/lock-file.js";
import { PipelineError, type RunnerEnv } from "../pipeline/context.js";

export function buildLockPath(dir: string, uuid: string) {
  return join(dir, `build-${uuid}.lock`);
}
export async function lockBuild(env: RunnerEnv, uuid: string, jobId: string) {
  try {
    return await acquireLock(buildLockPath(env.locksDir, uuid), {
      jobId,
      op: "build",
      startedAt: env.clock().toISOString(),
    });
  } catch (cause) {
    if (cause instanceof LockHeldError)
      throw new PipelineError(3, [
        `A build of this course is already running (${cause.holder?.jobId ?? "unknown job"}).`,
      ]);
    throw cause;
  }
}
