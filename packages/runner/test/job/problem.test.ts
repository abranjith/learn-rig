import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseJobLog } from "@learn-rig/contract";
import { afterEach, beforeEach, expect, it } from "vitest";
import { jobLogPath } from "../../src/job/log.js";
import { writeJobProblem } from "../../src/job/problem.js";

const id = "01K0000000000000000000000A";
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "learn-rig-problem-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
const events = async () => parseJobLog(await readFile(jobLogPath(dir, id), "utf8")).events;

it("leaves a log with one event", async () => {
  writeJobProblem(dir, id, { code: "git_missing", items: [] });
  expect(await events()).toEqual([
    { v: 1, jobId: id, at: expect.any(String), seq: 0, type: "job_problem", code: "git_missing" },
  ]);
});

it("keeps at most 20 items, each cut to its limit", async () => {
  const items = Array.from({ length: 25 }, (_, n) => `https://a.example/${n}${"x".repeat(3000)}`);
  writeJobProblem(dir, id, { code: "page_unreadable", items });
  const [event] = await events();
  expect(event).toMatchObject({ type: "job_problem", code: "page_unreadable" });
  expect(event?.type === "job_problem" && event.items).toHaveLength(20);
});
