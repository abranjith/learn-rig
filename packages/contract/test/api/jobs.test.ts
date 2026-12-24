import { expect, it } from "vitest";
import { jobChangesSchema, jobRequestSchema } from "../../src/api/jobs.js";

const file = {
  path: "nodes/layer.md",
  oldPath: "nodes/old.md",
  change: "renamed",
  binary: false,
  additions: 1,
  deletions: 0,
  hunks: [],
  truncated: false,
};
const commit = {
  sha: "a".repeat(40),
  seq: 1,
  scope: null,
  committedAt: 42,
  subject: "Change a layer",
  state: "present",
  onBranch: true,
  truncated: false,
  files: [file],
};
const response = {
  jobId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  rig: { uuid: "6b0d0dd4-fc32-4538-9cc2-c792063814e1", id: "paper" },
  commits: [commit],
  totals: { commits: 1, files: 1, additions: 1, deletions: 0 },
};

it("accepts a structured diff and rejects invalid shas", () => {
  expect(jobChangesSchema.parse(response)).toEqual(response);
  expect(
    jobChangesSchema.safeParse({ ...response, commits: [{ ...commit, sha: "--help" }] }).success,
  ).toBe(false);
});

it.each(["/root/file", "C:\\file", "../file", "a/../file", "\\server\\file"])(
  "rejects non-rig-relative file paths (%s)",
  (path) => {
    for (const key of ["path", "oldPath"]) {
      expect(
        jobChangesSchema.safeParse({
          ...response,
          commits: [{ ...commit, files: [{ ...file, [key]: path }] }],
        }).success,
      ).toBe(false);
    }
  },
);

it("accepts a request to find sources for some chapters or for all", () => {
  const rig = response.rig.uuid;
  const parse = (args: unknown) => jobRequestSchema.safeParse({ op: "research", rig, args });
  expect(parse({}).success).toBe(true);
  expect(parse({ tracks: ["networking"] }).success).toBe(true);
  for (const args of [{ tracks: ["C:/x"] }, { path: "x" }, { maxBudgetUsd: 1 }, undefined])
    expect(parse(args).success).toBe(false);
});
