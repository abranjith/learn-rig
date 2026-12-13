import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  type AcquireOptions,
  acquireLock,
  type HeldLock,
  LockHeldError,
  type LockInfo,
} from "./lock-file.js";

/** Another job holds the rig. A precondition (exit 3). */
export class RigLockedError extends Error {
  override readonly name = "RigLockedError";
  readonly holder: LockInfo | undefined;

  constructor(message: string, holder: LockInfo | undefined) {
    super(message);
    this.holder = holder;
  }
}

/**
 * The lock key of a rig: its uuid, or `path-<sha256 of the real folder path>` for a rig that does
 * not exist yet (`rig new`, FEAT-005).
 */
export async function rigLockKey(rig: {
  readonly uuid?: string;
  readonly dir: string;
}): Promise<string> {
  if (rig.uuid !== undefined) {
    return rig.uuid;
  }
  let real = rig.dir;
  try {
    real = await realpath(rig.dir);
  } catch {
    // A folder that does not exist yet keeps its given path.
  }
  return `path-${createHash("sha256").update(real).digest("hex")}`;
}

/** Takes `<locksDir>/<key>.lock` without waiting (D8): a held lock is an immediate error. */
export async function acquireRigLock(
  locksDir: string,
  key: string,
  info: Pick<LockInfo, "jobId" | "op" | "startedAt">,
  options: Omit<AcquireOptions, "waitMs"> = {},
): Promise<HeldLock> {
  try {
    return await acquireLock(join(locksDir, `${key}.lock`), info, { ...options, waitMs: 0 });
  } catch (error) {
    if (error instanceof LockHeldError) {
      const holder = error.holder;
      const who =
        holder === undefined ? "another rig command" : `job ${holder.jobId} (pid ${holder.pid})`;
      throw new RigLockedError(
        `the rig is locked by ${who}; wait for it to finish${error.foreign ? ` (${error.message})` : ""}`,
        holder,
      );
    }
    throw error;
  }
}
