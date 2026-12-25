import { type JobLogEvent, jobLogEventSchema } from "@learn-rig/contract";
import { expect, it } from "vitest";
import { buildTimes, timesText, timeText } from "../../../src/features/jobs/times.js";

const minute = 60_000;
const jobId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const state = (at: number, value: string): JobLogEvent =>
  jobLogEventSchema.parse({
    v: 1,
    jobId,
    seq: at,
    at: new Date(at * minute).toISOString(),
    type: "build_state",
    state: value,
    message: "",
  });
const job = (startedAt: number | null, endedAt: number | null, status = "succeeded") => ({
  status: status as "succeeded",
  startedAt: startedAt === null ? null : startedAt * minute,
  endedAt: endedAt === null ? null : endedAt * minute,
});

it("adds up the work of the stages and the waiting between them", () => {
  const events = [state(0, "running"), state(10, "waiting"), state(70, "running")];
  const stages = [job(0, 10), job(70, 72), job(null, null)];
  expect(buildTimes(job(0, 72), stages, events, 0)).toEqual({
    work: 12 * minute,
    waited: 60 * minute,
  });
});

it("counts a stage and a wait that still go on", () => {
  const running = job(0, null, "running");
  expect(buildTimes(running, [running], [state(3, "waiting")], 5 * minute)).toEqual({
    work: 5 * minute,
    waited: 2 * minute,
  });
  // A stage that broke off has no known end.
  expect(buildTimes(running, [job(0, null, "interrupted")], [], 5 * minute).work).toBe(0);
});

it("ends a wait with a build that broke off", () => {
  expect(buildTimes(job(0, 9), [], [state(4, "waiting")], 90 * minute).waited).toBe(5 * minute);
});

it("says the waiting only when it was worth a minute", () => {
  expect(timesText({ work: 12 * minute, waited: 20_000 })).toBe("12m 00s of work");
  expect(timesText({ work: 12 * minute, waited: 120 * minute })).toBe(
    "12m 00s of work · waited 2h 00m",
  );
});

it("leaves out a time that isn't known or too short to say", () => {
  expect([timeText(undefined), timeText(10), timeText(42_000)]).toEqual([[], [], ["42s"]]);
});
