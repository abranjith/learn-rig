import { join } from "node:path";
import { type AcquireOptions, acquireLock, type LockInfo } from "./lock-file.js";

/** How long a commit waits for another job's commit in the same repository. */
export const REPO_LOCK_WAIT_MS = 60_000;

/** Tasks of one job queue here, in process, before touching the lock file. */
const queues = new Map<string, Promise<void>>();

function queueKey(gitCommonDir: string): string {
  return process.platform === "win32" ? gitCommonDir.toLowerCase() : gitCommonDir;
}

/**
 * Runs `fn` while holding the repository's commit lock (plan critique #5): an in-process queue
 * keyed by the git common dir, then `<git-common-dir>/learn-rig-commit.lock`, so commits from
 * every job and worktree of one repository happen one at a time.
 */
export async function withRepoLock<T>(
  gitCommonDir: string,
  info: Pick<LockInfo, "jobId" | "op" | "startedAt">,
  fn: () => Promise<T>,
  options: AcquireOptions = {},
): Promise<T> {
  const key = queueKey(gitCommonDir);
  const previous = queues.get(key) ?? Promise.resolve();
  let done: () => void = () => undefined;
  const mine = new Promise<void>((resolve) => {
    done = resolve;
  });
  const tail = previous.then(() => mine);
  queues.set(key, tail);
  await previous;
  try {
    const lock = await acquireLock(join(gitCommonDir, "learn-rig-commit.lock"), info, {
      waitMs: REPO_LOCK_WAIT_MS,
      ...options,
    });
    try {
      return await fn();
    } finally {
      await lock.release();
    }
  } finally {
    done();
    if (queues.get(key) === tail) {
      queues.delete(key);
    }
  }
}
