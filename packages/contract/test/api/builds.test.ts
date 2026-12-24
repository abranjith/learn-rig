import { expect, it } from "vitest";
import {
  buildSummarySchema,
  jobListQuerySchema,
  jobRequestSchema,
  pauseAfterPartRequestSchema,
  wsServerMessageSchema,
} from "../../src/index.js";

const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const rig = "6b0d0dd4-fc32-4538-9cc2-c792063814e1";
const parses = (value: object) => jobRequestSchema.safeParse(value).success;

it("takes a build with its own options and only the Git consent as a flag", () => {
  const request = { op: "build", rig, args: {} };
  expect(parses(request)).toBe(true);
  expect(
    parses({
      ...request,
      args: { approve: true, pauseAfterPart: true, maxTotalUsd: 5 },
      flags: { gitInit: true },
    }),
  ).toBe(true);
  for (const flags of [{ model: "x" }, { dryRun: true }, { concurrency: 2 }, { gitInit: false }])
    expect(parses({ ...request, flags })).toBe(false);
  for (const args of [{ path: "C:/course" }, { maxTotalUsd: 0 }, { approve: "yes" }])
    expect(parses({ ...request, args })).toBe(false);
});

it("filters lists by kind and parent, and switches the pause", () => {
  expect(jobListQuerySchema.parse({ op: "build", parent: id })).toEqual({
    op: "build",
    parent: id,
    limit: 20,
  });
  expect(jobListQuerySchema.safeParse({ op: "new" }).success).toBe(true);
  expect(jobListQuerySchema.safeParse({ op: "other" }).success).toBe(false);
  expect(jobListQuerySchema.safeParse({ parent: "../x" }).success).toBe(false);
  expect(pauseAfterPartRequestSchema.safeParse({ enabled: true }).success).toBe(true);
  expect(pauseAfterPartRequestSchema.safeParse({ enabled: true, path: "x" }).success).toBe(false);
});

it("describes a build without progress, and tells clients to reload a course", () => {
  const summary = {
    id,
    rig,
    title: "Garden",
    origin: "cli",
    state: "paused",
    reason: "review",
    continuesAt: null,
    pauseAfterPart: true,
    dismissed: false,
    latest: true,
    startedAt: 1,
    endedAt: 2,
    contentAt: null,
    progress: null,
  };
  expect(buildSummarySchema.parse(summary)).toEqual(summary);
  expect(buildSummarySchema.safeParse({ ...summary, state: "asleep" }).success).toBe(false);
  expect(wsServerMessageSchema.safeParse({ type: "content", rig }).success).toBe(true);
  expect(wsServerMessageSchema.safeParse({ type: "content", rig: "path" }).success).toBe(false);
});
