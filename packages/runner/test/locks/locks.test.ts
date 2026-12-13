import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { acquireLock, LockHeldError, processExists } from "../../src/locks/lock-file.js";
import { withRepoLock } from "../../src/locks/repo-lock.js";
import { acquireRigLock, RigLockedError, rigLockKey } from "../../src/locks/rig-lock.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "learn-rig-locks-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const INFO = {
  jobId: "01JOBAAAAAAAAAAAAAAAAAAAAA",
  op: "author",
  startedAt: "2026-12-12T00:00:00Z",
};
const DEAD_PID = 2 ** 22 + 12345;

describe("acquireLock", () => {
  it("writes who holds it and releases", async () => {
    const path = join(dir, "a.lock");
    const lock = await acquireLock(path, INFO);
    expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({ ...INFO, pid: process.pid });
    await lock.release();
    await lock.release();
    expect(await readdir(dir)).toEqual([]);
  });

  it("a second acquire fails with the holder named", async () => {
    const path = join(dir, "a.lock");
    const lock = await acquireLock(path, INFO);
    const error = await acquireLock(path, { ...INFO, jobId: "other" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LockHeldError);
    expect((error as LockHeldError).holder?.jobId).toBe(INFO.jobId);
    expect((error as Error).message).toContain(`job ${INFO.jobId}`);
    await lock.release();
  });

  it("takes over a lock left by a dead process on this host", async () => {
    const path = join(dir, "a.lock");
    const stale = { ...INFO, pid: DEAD_PID, hostname: "this-host" };
    await writeFile(path, JSON.stringify(stale));
    const taken: unknown[] = [];
    const lock = await acquireLock(path, INFO, {
      hostname: "this-host",
      isAlive: (pid) => pid !== DEAD_PID,
      onTakeover: (info) => taken.push(info),
    });
    expect(taken).toEqual([stale]);
    expect(JSON.parse(await readFile(path, "utf8")).pid).toBe(process.pid);
    await lock.release();
  });

  it("never takes over a lock from another host", async () => {
    const path = join(dir, "a.lock");
    await writeFile(path, JSON.stringify({ ...INFO, pid: DEAD_PID, hostname: "far-away" }));
    const error = await acquireLock(path, INFO, { hostname: "here", isAlive: () => false }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(LockHeldError);
    expect((error as LockHeldError).foreign).toBe(true);
    expect((error as Error).message).toContain(`delete ${path}`);
  });

  it("an unreadable lock is treated as held", async () => {
    const path = join(dir, "a.lock");
    await writeFile(path, "garbage");
    await expect(acquireLock(path, INFO)).rejects.toThrow(/unreadable lock/);
  });

  it("waits for a holder that releases", async () => {
    const path = join(dir, "a.lock");
    const first = await acquireLock(path, INFO);
    setTimeout(() => void first.release(), 150);
    const second = await acquireLock(path, INFO, { waitMs: 5000, pollMs: 20 });
    await second.release();
  });

  it("release does not remove a lock someone else now holds", async () => {
    const path = join(dir, "a.lock");
    const lock = await acquireLock(path, INFO);
    await writeFile(
      path,
      JSON.stringify({ ...INFO, jobId: "someone-else", pid: 1, hostname: "h" }),
    );
    await lock.release();
    expect(JSON.parse(await readFile(path, "utf8")).jobId).toBe("someone-else");
  });

  it("processExists knows this process", () => {
    expect(processExists(process.pid)).toBe(true);
    expect(processExists(DEAD_PID)).toBe(false);
  });
});

describe("rig lock", () => {
  it("is keyed by uuid, or by the hashed real path for a rig that does not exist yet", async () => {
    expect(await rigLockKey({ uuid: "u-1", dir })).toBe("u-1");
    const key = await rigLockKey({ dir: join(dir, "not-yet") });
    expect(key).toMatch(/^path-[0-9a-f]{64}$/);
    expect(await rigLockKey({ dir: join(dir, "not-yet") })).toBe(key);
  });

  it("a held rig lock is an immediate error naming the job and pid", async () => {
    const lock = await acquireRigLock(dir, "rig-1", INFO);
    const error = await acquireRigLock(dir, "rig-1", INFO).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RigLockedError);
    expect((error as Error).message).toBe(
      `the rig is locked by job ${INFO.jobId} (pid ${process.pid}); wait for it to finish`,
    );
    await lock.release();
    await (await acquireRigLock(dir, "rig-1", INFO)).release();
  });
});

describe("withRepoLock", () => {
  it("runs callers one at a time, in order", async () => {
    const events: string[] = [];
    const task = (name: string, ms: number) =>
      withRepoLock(dir, INFO, async () => {
        events.push(`start ${name}`);
        await new Promise((resolve) => setTimeout(resolve, ms));
        events.push(`end ${name}`);
        return name;
      });
    const results = await Promise.all([task("a", 40), task("b", 5), task("c", 5)]);
    expect(results).toEqual(["a", "b", "c"]);
    expect(events).toEqual(["start a", "end a", "start b", "end b", "start c", "end c"]);
    expect(await readdir(dir)).toEqual([]);
  });

  it("releases after a failure", async () => {
    await expect(withRepoLock(dir, INFO, () => Promise.reject(new Error("boom")))).rejects.toThrow(
      "boom",
    );
    expect(await withRepoLock(dir, INFO, async () => "ok")).toBe("ok");
  });

  it("waits for a lock file held by another process", async () => {
    const held = await acquireLock(join(dir, "learn-rig-commit.lock"), {
      ...INFO,
      jobId: "other-job",
    });
    setTimeout(() => void held.release(), 100);
    expect(await withRepoLock(dir, INFO, async () => "done", { pollMs: 20 })).toBe("done");
  });
});
