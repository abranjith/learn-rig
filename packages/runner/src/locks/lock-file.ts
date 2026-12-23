import { randomBytes } from "node:crypto";
import { link, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { hostname as osHostname } from "node:os";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { type LockInfo, lockInfoSchema } from "@learn-rig/contract";

export type { LockInfo } from "@learn-rig/contract";

/**
 * A lock file that records who holds it (plan §7 asks for the PID, which `proper-lockfile` does
 * not record). Created with an exclusive hard link, so it appears whole or not at all. A lock is
 * stale only when it was written on this host by a process that no longer exists (D8).
 */

/** The lock is held by someone else. */
export class LockHeldError extends Error {
  override readonly name = "LockHeldError";
  readonly path: string;
  /** Undefined when the lock file could not be read. */
  readonly holder: LockInfo | undefined;
  /** True when the holder is on another host, so it can never be taken over automatically. */
  readonly foreign: boolean;

  constructor(path: string, holder: LockInfo | undefined, foreign: boolean, message: string) {
    super(message);
    this.path = path;
    this.holder = holder;
    this.foreign = foreign;
  }
}

export interface HeldLock {
  readonly path: string;
  readonly info: LockInfo;
  /** Removes the lock if it is still ours. Safe to call twice. */
  release(): Promise<void>;
}

export interface AcquireOptions {
  /** How long to keep trying, in ms. 0 (default) fails at once when the lock is held. */
  readonly waitMs?: number;
  readonly pollMs?: number;
  /** Injected for tests. */
  readonly hostname?: string;
  readonly isAlive?: (pid: number) => boolean;
  /** Called when a stale lock is replaced. */
  readonly onTakeover?: (stale: LockInfo) => void;
}

/** True when a process with this id exists (EPERM means it exists but belongs to someone else). */
export function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function readHolder(path: string): Promise<LockInfo | undefined | null> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
  try {
    const parsed = lockInfoSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Who holds a lock now, by the same rule `acquireLock` uses: undefined when it is free or stale.
 * `info` is missing when the file can't be read, which still counts as held.
 */
export async function lockHolder(path: string): Promise<{ readonly info?: LockInfo } | undefined> {
  const info = await readHolder(path);
  if (info === null) return undefined;
  if (info === undefined) return {};
  return info.hostname === osHostname() && !processExists(info.pid) ? undefined : { info };
}

function sameHolder(a: LockInfo, b: LockInfo): boolean {
  return (
    a.pid === b.pid &&
    a.hostname === b.hostname &&
    a.startedAt === b.startedAt &&
    a.jobId === b.jobId
  );
}

/** Creates the lock file with all its content at once; false when it already exists. */
async function createExclusive(path: string, text: string): Promise<boolean> {
  const temp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(temp, text, { encoding: "utf8", mode: 0o600 });
  try {
    await link(temp, path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      return false;
    }
    throw error;
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

/** Moves a stale lock aside; returns true when the moved file was the stale one we saw. */
async function removeStale(path: string, stale: LockInfo): Promise<boolean> {
  const aside = `${path}.stale-${randomBytes(4).toString("hex")}`;
  try {
    await rename(path, aside);
  } catch {
    return false;
  }
  const moved = await readHolder(aside);
  if (moved !== null && moved !== undefined && sameHolder(moved, stale)) {
    await unlink(aside).catch(() => undefined);
    return true;
  }
  // Someone replaced the stale lock between our read and our rename: put theirs back.
  await rename(aside, path).catch(() => undefined);
  return false;
}

function describeHolder(holder: LockInfo | undefined): string {
  return holder === undefined
    ? "an unreadable lock"
    : `job ${holder.jobId} (${holder.op}, pid ${holder.pid} on ${holder.hostname}, since ${holder.startedAt})`;
}

/**
 * Takes the lock at `path`, writing `info` into it. Waits up to `waitMs` for a live holder, and
 * replaces a stale one. Throws `LockHeldError` when the lock stays held.
 */
export async function acquireLock(
  path: string,
  info: Omit<LockInfo, "hostname" | "pid"> & Partial<Pick<LockInfo, "hostname" | "pid">>,
  options: AcquireOptions = {},
): Promise<HeldLock> {
  const host = options.hostname ?? osHostname();
  const record: LockInfo = {
    pid: info.pid ?? process.pid,
    hostname: info.hostname ?? host,
    jobId: info.jobId,
    op: info.op,
    startedAt: info.startedAt,
  };
  const isAlive = options.isAlive ?? processExists;
  const deadline = Date.now() + (options.waitMs ?? 0);
  const pollMs = options.pollMs ?? 100;
  const text = `${JSON.stringify(record)}\n`;
  await mkdir(dirname(path), { recursive: true });

  for (;;) {
    if (await createExclusive(path, text)) {
      let released = false;
      return {
        path,
        info: record,
        async release() {
          if (released) {
            return;
          }
          released = true;
          const current = await readHolder(path);
          if (current !== null && current !== undefined && sameHolder(current, record)) {
            await unlink(path).catch(() => undefined);
          }
        },
      };
    }
    const holder = await readHolder(path);
    if (holder === null) {
      continue;
    }
    const foreign = holder !== undefined && holder.hostname !== host;
    if (holder !== undefined && !foreign && !isAlive(holder.pid)) {
      if (await removeStale(path, holder)) {
        options.onTakeover?.(holder);
      }
      continue;
    }
    if (Date.now() >= deadline) {
      const how = foreign
        ? `; it was taken on another computer (${holder?.hostname}), so learn-rig will not remove it: delete ${path} if that job is no longer running`
        : holder === undefined
          ? `; if no rig command is running, delete ${path}`
          : "";
      throw new LockHeldError(path, holder, foreign, `locked by ${describeHolder(holder)}${how}`);
    }
    await sleep(pollMs);
  }
}
