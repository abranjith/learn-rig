import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  createBuildControl,
  readBuildControl,
  removeBuildControl,
  writeBuildControl,
} from "../../src/home/build-control.js";

const RIG = "5b0c2a54-0f0e-4c43-9d8a-6a5e0f6a7b11";
const OTHER = "72b1b4b8-a232-4270-87ad-a64eb202e625";
const [A, B, C] = [
  "01J00000000000000000000001",
  "01J00000000000000000000002",
  "01J00000000000000000000003",
] as const;
let root: string;
let dir: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "learn-rig-builds-"));
  dir = join(root, "builds");
});
afterEach(() => rm(root, { recursive: true, force: true }));

it("creates, reads, changes and removes the switches", async () => {
  await createBuildControl(dir, A, { rigUuid: RIG, pauseAfterPart: false });
  expect(await readBuildControl(dir, A)).toEqual({ v: 1, rigUuid: RIG, pauseAfterPart: false });
  expect(await writeBuildControl(dir, A, { pauseAfterPart: true })).toBe(true);
  expect(await readBuildControl(dir, A)).toMatchObject({ rigUuid: RIG, pauseAfterPart: true });
  await removeBuildControl(dir, A);
  expect(await writeBuildControl(dir, A, { pauseAfterPart: true })).toBe(false);
  expect(await readdir(dir)).toEqual([]);
  await removeBuildControl(dir, A);
});

it("reads a damaged file as undefined", async () => {
  await createBuildControl(dir, A, { rigUuid: RIG, pauseAfterPart: false });
  await writeFile(join(dir, `${A}.json`), "{");
  expect(await readBuildControl(dir, A)).toBeUndefined();
  expect(await writeBuildControl(dir, A, { pauseAfterPart: true })).toBe(false);
});

it("removes leftovers of the same course only", async () => {
  await createBuildControl(dir, A, { rigUuid: RIG, pauseAfterPart: true });
  await createBuildControl(dir, B, { rigUuid: OTHER, pauseAfterPart: true });
  await createBuildControl(dir, C, { rigUuid: RIG, pauseAfterPart: false });
  expect((await readdir(dir)).sort()).toEqual([`${B}.json`, `${C}.json`]);
});

it("refuses an id that isn't a ULID before touching a path", async () => {
  await expect(readBuildControl(dir, "../x")).rejects.toThrow();
  await expect(writeBuildControl(dir, "../x", { pauseAfterPart: true })).rejects.toThrow();
  await expect(removeBuildControl(dir, "../x")).rejects.toThrow();
  await expect(
    createBuildControl(dir, "../x", { rigUuid: RIG, pauseAfterPart: true }),
  ).rejects.toThrow();
});
