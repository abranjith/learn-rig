import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, type MockInstance, vi } from "vitest";
import { RigCache } from "../src/rig-cache.js";
import { fixture } from "./helpers/fixture.js";

let context: Awaited<ReturnType<typeof fixture>>;
let cache: RigCache;
let uuid: string;
let refresh: MockInstance<RigCache["refresh"]>;
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
beforeEach(async () => {
  vi.clearAllMocks();
  context = await fixture();
  cache = new RigCache(context.db, context.home, context.clock, logger);
  await cache.refresh();
  uuid = cache.resolve("aws-mini").uuid;
  refresh = vi.spyOn(cache, "refresh");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(async () => {
  vi.useRealTimers();
  await cache.close();
  await context.close();
});

/** Holds each refresh open until told. */
function hold() {
  const releases: (() => void)[] = [];
  refresh.mockImplementation(() => new Promise<void>((resolve) => releases.push(resolve)));
  return releases;
}
const settled = async (promise: Promise<unknown>) => {
  let done = false;
  void promise.then(
    () => (done = true),
    () => (done = true),
  );
  await vi.advanceTimersByTimeAsync(0);
  return done;
};

it("answers many calls with one refresh, a second after the first", async () => {
  const releases = hold();
  const calls = Array.from({ length: 10 }, () => cache.refreshSoon(uuid));
  expect(new Set(calls).size).toBe(1);
  await vi.advanceTimersByTimeAsync(999);
  expect(refresh).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(refresh.mock.calls).toEqual([[uuid, { keepLoaded: true }]]);
  expect(await settled(Promise.all(calls))).toBe(false);
  releases[0]?.();
  expect(await settled(Promise.all(calls))).toBe(true);
  expect(logger.debug).toHaveBeenCalledWith(
    { rig: uuid, ms: expect.any(Number) },
    "live course refresh",
  );
});

it("refreshes once more for calls that came during a refresh", async () => {
  const releases = hold();
  const first = cache.refreshSoon(uuid);
  await vi.advanceTimersByTimeAsync(1000);
  const late = [cache.refreshSoon(uuid), cache.refreshSoon(uuid)];
  releases[0]?.();
  await first;
  expect(await settled(Promise.all(late))).toBe(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(refresh).toHaveBeenCalledTimes(2);
  releases[1]?.();
  await Promise.all(late);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("lets other work wait for a live refresh, and still refuses a second rebuild", async () => {
  const releases = hold();
  const live = cache.refreshSoon(uuid);
  await vi.advanceTimersByTimeAsync(1000);
  const work = vi.fn(async () => "done");
  const first = cache.exclusive(work);
  await expect(cache.exclusive(work)).rejects.toMatchObject({ code: "rebuild_running" });
  expect(await settled(first)).toBe(false);
  expect(work).not.toHaveBeenCalled();
  releases[0]?.();
  await live;
  await expect(first).resolves.toBe("done");
});

it("waits for a requested rebuild before it reads the course", async () => {
  const releases = hold();
  let finish = () => {};
  const rebuild = cache.exclusive(() => new Promise<void>((resolve) => (finish = resolve)));
  const live = cache.refreshSoon(uuid);
  await vi.advanceTimersByTimeAsync(2000);
  expect(refresh).not.toHaveBeenCalled();
  finish();
  await rebuild;
  await vi.advanceTimersByTimeAsync(0);
  expect(refresh).toHaveBeenCalledTimes(1);
  releases[0]?.();
  await live;
});

it("does nothing more once it is closed", async () => {
  const pending = cache.refreshSoon(uuid);
  await cache.close();
  await pending;
  await cache.refreshSoon(uuid);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(refresh).not.toHaveBeenCalled();
});

it("keeps going after a refresh that failed", async () => {
  refresh.mockRejectedValueOnce(new Error("private path"));
  const failed = cache.refreshSoon(uuid);
  await vi.advanceTimersByTimeAsync(1000);
  await failed;
  expect(logger.warn).toHaveBeenCalledWith(
    { rig: uuid },
    "could not refresh a course while a job runs",
  );
  refresh.mockResolvedValue(undefined);
  const next = cache.refreshSoon(uuid);
  await vi.advanceTimersByTimeAsync(5000);
  await next;
  expect(refresh).toHaveBeenCalledTimes(2);
});

it("keeps the course while its files are being written, until a job has ended", async () => {
  vi.useRealTimers();
  const { path } = cache.resolve(uuid);
  if (!path) throw new Error("missing course");
  const outline = join(path, "curriculum.yaml");
  await rename(outline, `${outline}.old`);
  await writeFile(outline, "status: approved\ntracks:\n  - id: netw");
  await cache.refreshSoon(uuid);
  expect(cache.resolve(uuid).availability).toBe("available");
  expect(cache.get(uuid)?.rig.curriculum?.tracks).toHaveLength(2);
  await rm(outline);
  await rename(`${outline}.old`, outline);
  await writeFile(join(path, "nodes/vpc-basics/L0.md"), "---\ncontract: 1\n---\n");
  await cache.afterJob(uuid);
  expect(cache.resolve(uuid).availability).toBe("available");
});
