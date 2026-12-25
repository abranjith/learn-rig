import type { Job } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import {
  creationStages,
  creationState,
  type LoggedJob,
} from "../../../src/features/create-course/creation-state.js";
import {
  child,
  childId,
  creation,
  creationId,
  log,
  plan,
  problem,
  saved,
  start,
  stop,
  taskEnd,
  taskStart,
} from "./fixture.js";

const logged = (
  n: number,
  events: Parameters<typeof log>[1][] = [],
  status: Job["status"] = "succeeded",
): LoggedJob => ({ job: child(n, { status }), events: log(childId(n), ...events) });
const outline = logged(1, [start("new"), taskStart("design", 1, "rig"), taskEnd("design")]);
const search = (...events: Parameters<typeof log>[1][]) => [
  start("research"),
  plan("roots", "stems"),
  ...events,
];
const notes = [start("research", { mode: "notes" }), plan("roots")];
const failedJob = { status: "failed", exitCode: 1 } as const;

describe("creationState", () => {
  const half = logged(
    2,
    search(taskStart("roots"), taskEnd("roots"), taskStart("stems"), taskEnd("stems", "gate")),
    "failed",
  );
  it.each<[string, Job, LoggedJob[], unknown]>([
    ["queued", creation({ status: "queued" }), [], { kind: "running" }],
    ["running", saved(), [outline], { kind: "running" }],
    ["ready", saved({ status: "succeeded" }), [outline, logged(2)], { kind: "ready" }],
    ["stopped", creation({ status: "cancelled" }), [], { kind: "stopped" }],
    ["stopped with a course", saved({ status: "cancelled" }), [outline], { kind: "stopped" }],
    ["interrupted", creation({ status: "interrupted" }), [], { kind: "interrupted" }],
    [
      "a chapter failed",
      saved(failedJob),
      [outline, half],
      { kind: "chapters_failed", chapters: ["stems"] },
    ],
    [
      "a chapter failed, then the notes were matched",
      saved(failedJob),
      [outline, half, logged(3, notes)],
      { kind: "chapters_failed", chapters: ["stems"] },
    ],
    [
      "a chapter that worked the second time, and notes that didn't",
      saved(failedJob),
      [
        outline,
        logged(2, search(taskStart("roots"), taskStart("roots", 2), taskEnd("roots"))),
        logged(3, [...notes, taskStart("roots"), taskEnd("roots", "timeout")], "failed"),
      ],
      { kind: "failed", reason: "timeout", items: [] },
    ],
    [
      "the outline failed",
      creation(failedJob),
      [logged(1, [taskStart("design", 1, "rig"), taskEnd("design", "auth_required")], "failed")],
      { kind: "failed", reason: "auth_required", items: [] },
    ],
    [
      "a limit stopped the search",
      saved(failedJob),
      [
        outline,
        logged(2, search(stop("usage_limited"), taskEnd("roots", "usage_limited")), "failed"),
      ],
      { kind: "failed", reason: "usage_limited", items: [] },
    ],
    [
      "the spending limit was reached",
      saved(failedJob),
      [outline, logged(2, search(stop("spending_limit")), "failed")],
      { kind: "failed", reason: "budget_exceeded", items: [] },
    ],
    [
      "a log cut off in the middle",
      saved(failedJob),
      [outline, logged(2, search(taskStart("roots")), "failed")],
      { kind: "failed", reason: undefined, items: [] },
    ],
  ])("%s", (_name, job, children, state) => {
    expect(creationState(job, [], children)).toEqual(state);
  });

  it("takes the reason from a task that couldn't start", () => {
    expect(
      creationState(
        creation(failedJob),
        log(creationId, problem("page_unreadable", ["https://tea.example.org/a"])),
        [],
      ),
    ).toEqual({
      kind: "failed",
      reason: "page_unreadable",
      items: ["https://tea.example.org/a"],
    });
  });
});

describe("creationStages", () => {
  const states = (job: Job, children: LoggedJob[]) =>
    creationStages(job, children).map(({ id, state }) => `${id} ${state}`);
  const withNotes = { args: { id: "tea", sources: ["notes"] } };

  it("starts with the outline, and leaves the notes out without own sources", () => {
    expect(states(creation(), [])).toEqual(["topics current", "sources waiting"]);
    expect(states(creation(withNotes), [])).toEqual([
      "topics current",
      "sources waiting",
      "notes waiting",
    ]);
  });

  it("reads own sources of a task from a terminal", () => {
    const sources = (value: unknown) =>
      creationStages(creation({ args: { sources: value } }), []).length;
    expect([
      sources({ local: ["notes"], mcp: [] }),
      sources({ local: [], mcp: [] }),
      sources([]),
      sources("x"),
    ]).toEqual([3, 2, 2, 2]);
  });

  it("moves on between two jobs", () => {
    expect(states(saved(), [outline])).toEqual(["topics done", "sources current"]);
  });

  it("counts the chapters that have sources", () => {
    const events = search(
      taskStart("roots"),
      taskEnd("roots"),
      taskStart("stems"),
      taskEnd("stems", "gate"),
    );
    expect(creationStages(saved(), [outline, logged(2, events, "running")])[1]).toMatchObject({
      id: "sources",
      state: "current",
      done: 1,
      total: 2,
    });
  });

  it("shows how each stage ended", () => {
    const job = saved({ ...failedJob, ...withNotes });
    expect(states(job, [outline, logged(2, search(), "failed"), logged(3, notes)])).toEqual([
      "topics done",
      "sources attention",
      "notes done",
    ]);
    // Nothing waits or runs once the task has ended.
    const ended = saved({ status: "interrupted", ...withNotes });
    expect(states(ended, [outline, logged(2, search(), "running")])).toEqual([
      "topics done",
      "sources stopped",
      "notes stopped",
    ]);
  });
});
