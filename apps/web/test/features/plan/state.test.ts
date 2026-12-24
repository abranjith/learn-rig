import { describe, expect, it } from "vitest";
import { planPageState, unfinishedParts } from "../../../src/features/plan/state.js";
import { approved, build, part, plan, response, site, topic } from "./fixture.js";

const running = { op: "plan-edit", status: "running" } as const;
const waitingSite = { siteAccess: [site("new.example.org", { state: "waiting" })] };
const written = { chapters: [{ ...plan.chapters[0], topics: [topic("a", { written: true })] }] };
const done = { parts: [part("a", { state: "done" }), part("b", { state: "unsupported" })] };

describe("planPageState", () => {
  it.each([
    ["working", response(), running],
    ["working", response({ build: { ...build, state: "running" } }), running],
    ["building", response({ build: { ...build, state: "running" } }), undefined],
    ["building", response({ build, plan: approved }), { op: "build", status: "running" }],
    ["waiting", response({ build: { ...build, state: "waiting" } }), undefined],
    ["draft", response(), undefined],
    ["draft", response({ plan: waitingSite }), undefined],
    ["draft", response({ build: { ...build, state: "stopped" } }), undefined],
    ["draft", response(), { ...running, status: "succeeded" }],
    [
      "changes",
      response({ plan: approved, pendingChanges: [{ type: "retire", id: "soil" }] }),
      undefined,
    ],
    ["changes", response({ plan: { ...approved, ...done, ...waitingSite } }), undefined],
    ["ready", response({ plan: approved }), undefined],
    ["partial", response({ plan: { ...approved, ...written } as never }), undefined],
    [
      "partial",
      response({ plan: { ...approved, parts: [part("a", { started: true })] } }),
      undefined,
    ],
    ["complete", response({ plan: { ...approved, ...done } }), undefined],
  ] as const)("is %s", (expected, given, job) => {
    expect(planPageState(given, job)).toBe(expected);
  });

  it("counts a part that waits for lessons as unfinished", () => {
    const parts = [part("a", { state: "done" }), part("b", { state: "waiting", lessons: 0 })];
    expect(unfinishedParts({ parts }).map(({ id }) => id)).toEqual(["b"]);
  });
});
