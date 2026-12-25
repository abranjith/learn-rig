import { expect, it } from "vitest";
import { opLabel } from "../../../src/features/jobs/describe.js";
import {
  buildJobRequest,
  opAvailability,
  opDefaults,
  rigOperations,
} from "../../../src/features/jobs/ops.js";
import { detail, rig } from "../../support/fake-api.js";
import { jobFixture } from "./fixtures.js";

it.each(rigOperations)(
  "validates the %s form with defaults and omits empty optional fields",
  (op) => {
    const form = { ...opDefaults(detail, op), rig: rig.uuid };
    const source =
      op === "bridge-add"
        ? { ...form, bridge: "map", label: "  The map  ", familiar: "" }
        : op === "review"
          ? { ...form, level: " " }
          : { ...form, limit: "" };
    const result = buildJobRequest(op, source, { model: "", concurrency: "" });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected supported operation");
    expect(result.request).not.toHaveProperty("flags");
    expect(result.request.args).not.toHaveProperty("limit");
    if (result.request.op === "author") expect(result.request.args.level).toBe("L0");
    if (result.request.op === "assess") expect(result.request.args.what).toBe("cards");
    if (result.request.op === "refresh") expect(result.request.args.checkOnly).toBe(true);
    if (result.request.op === "review") expect(result.request.args.bridges).toBe(true);
    if (result.request.op === "bridge-add")
      expect(result.request.args).toEqual({ bridge: "map", label: "The map" });
  },
);

it("maps schema refinements and rejects invalid advanced flags", () => {
  expect(
    buildJobRequest(
      "author",
      { rig: rig.uuid, level: "L0", tracks: ["track-one"], node: "first-topic" },
      {},
    ),
  ).toMatchObject({ ok: false, issues: { node: ["Choose chapters or a single topic."] } });
  expect(buildJobRequest("assess", { rig: rig.uuid, what: "cards", count: "2" }, {})).toMatchObject(
    { ok: false, issues: { count: ["--count applies to scenarios"] } },
  );
  expect(
    buildJobRequest("assess", { rig: rig.uuid, what: "scenarios", count: "6" }, { dryRun: true }),
  ).toMatchObject({
    ok: true,
    request: { args: { what: "scenarios", count: 6 }, flags: { dryRun: true } },
  });
  expect(
    buildJobRequest("bridge-add", { rig: rig.uuid, bridge: "Uppercase", label: "Label" }, {}),
  ).toMatchObject({ ok: false, issues: { bridge: expect.any(Array) } });
  expect(
    buildJobRequest("next", { rig: rig.uuid }, { model: " -unknown", concurrency: "9" }),
  ).toMatchObject({
    ok: false,
    issues: { model: expect.any(Array), concurrency: expect.any(Array) },
  });
});

it("chooses the shallowest level with missing lessons", () => {
  const complete = { expected: 1, written: 1, reviewed: 0 };
  const levels = { ...detail.coverage.totals.levels, L0: complete };
  const completeL0 = {
    ...detail,
    coverage: { ...detail.coverage, totals: { ...detail.coverage.totals, levels } },
  };
  expect(opDefaults(completeL0, "author")).toEqual({ level: "L1" });
});

it("applies availability, busy, curriculum and phase rules in order", () => {
  const busy = jobFixture({ status: "running" });
  expect(opAvailability({ ...detail, availability: "missing" }, "next", busy)).toMatchObject({
    enabled: false,
    reason: "This course is unavailable",
  });
  const proposed = { ...detail, curriculum: { ...detail.curriculum, status: "proposed" as const } };
  expect(opAvailability(proposed, "bridge-add", busy)).toMatchObject({
    enabled: false,
    jobId: busy.id,
  });
  expect(opAvailability(proposed, "bridge-add", { ...busy, origin: "cli" })).toEqual({
    enabled: true,
  });
  expect(opAvailability(proposed, "review")).toMatchObject({
    enabled: false,
    reason: "Approve the plan first",
  });
  expect(
    opAvailability(
      { ...detail, phases: detail.phases.map((phase) => ({ ...phase, state: "unsupported" })) },
      "next",
    ),
  ).toMatchObject({ enabled: false, reason: "All stages are done" });
  expect(opAvailability(detail, "next")).toEqual({ enabled: true });
});
it.each([
  ["next", "Write the next stage"],
  ["author", "Go deeper"],
  ["refresh", "Check sources again"],
  ["assess", "Add practice"],
  ["bridge-add", "Add a comparison"],
  ["review", "Mark as checked"],
  ["approve", "Approve the plan"],
  ["revise", "Update the plan"],
  ["grade", "Check answer"],
  ["revert", "Undo"],
  ["new", "Create course"],
  ["research", "Find sources"],
  ["build", "Build the course"],
  ["plan-edit", "Change the plan"],
])("names %s", (op, label) => expect(opLabel(op)).toBe(label));
