import type { Job, PlanResponse } from "@learn-rig/contract";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { jobFixture } from "../jobs/fixtures.js";
import {
  approved,
  build,
  button,
  heading,
  openPlan,
  part,
  plan,
  response,
  status,
} from "./fixture.js";

const PAUSE = "Pause after each stage so I can review it";
const LIMIT = "Spending limit in dollars (optional)";
const newest = (args: Job["args"]) => [
  jobFixture({ id: build.id, op: "build", args, build: { ...build, state: "paused" } }),
];
/** The plan page with a server that accepts a build. */
const open = (first: PlanResponse, options: Parameters<typeof openPlan>[1] = {}) => {
  const view = openPlan(first, {
    start: () => {
      view.state.plan = { ...view.state.plan, build };
      return Response.json(jobFixture({ id: build.id, op: "build", status: "running" }), {
        status: 202,
      });
    },
    ...options,
  });
  return view;
};
const started = {
  ...approved,
  parts: [
    part("a", { state: "done", started: true, done: 4 }),
    part("b", { state: "partial", started: true, done: 1 }),
    part("c", { unit: "challenge", lessons: 2 }),
  ],
};
const withBuild = (extra: Partial<typeof build>, changed = started) =>
  response({ plan: changed, build: { ...build, ...extra } as typeof build });

describe("the main button", () => {
  it.each([
    ["Approve and build", response(), { approve: true, pauseAfterPart: false }],
    ["Build this course", response({ plan: approved }), { pauseAfterPart: false }],
    ["Continue building", response({ plan: started }), { pauseAfterPart: false }],
  ])("%s starts one build", async (name, given, args) => {
    const { sent } = open(given);
    await heading();
    expect(screen.getByRole("switch", { name: PAUSE }).getAttribute("aria-checked")).toBe("false");
    expect(document.querySelectorAll('[data-variant="primary"]')).toHaveLength(1);
    fireEvent.click(button(name));
    fireEvent.click(button(name));
    expect(await screen.findByText("Writing your course")).toBeTruthy();
    expect(sent()).toEqual([["/api/jobs", { op: "build", rig: given.rig.uuid, args }]]);
    expect(screen.getByTestId("plan-state").textContent).toBe("Building");
    expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("doesn't bring back a question that was closed before", async () => {
    const question = "Which climate do you garden in?";
    open(response({ plan: { questions: [question] } }));
    await heading();
    fireEvent.click(button(`Answer: ${question}`));
    await screen.findByRole("dialog");
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(button("Approve and build"));
    expect(await screen.findByText("Writing your course")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sends the options the learner set", async () => {
    const { sent } = open(response());
    await heading();
    fireEvent.click(screen.getByRole("switch", { name: PAUSE }));
    fireEvent.change(screen.getByLabelText(LIMIT), { target: { value: "12.5" } });
    fireEvent.click(button("Approve and build"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].args).toEqual({ approve: true, pauseAfterPart: true, maxTotalUsd: 12.5 });
  });

  it.each(["0", "-3", "ten", "Infinity"])("refuses %s as a limit", async (value) => {
    const { sent } = open(response());
    await heading();
    fireEvent.change(screen.getByLabelText(LIMIT), { target: { value } });
    fireEvent.click(button("Approve and build"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Enter an amount above 0, or leave it empty.",
    );
    expect(sent()).toEqual([]);
  });

  it("continues with the options of the last build, in sight", async () => {
    const { sent } = open(withBuild({ state: "paused", reason: "review", pauseAfterPart: true }), {
      newest: newest({ pauseAfterPart: true, maxTotalUsd: 5 }),
    });
    await heading();
    const limit = screen.getByLabelText<HTMLInputElement>(LIMIT);
    await waitFor(() => expect(limit.value).toBe("5"));
    expect(limit.closest("details")?.open).toBe(true);
    fireEvent.click(button("Continue building"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].args).toEqual({ pauseAfterPart: true, maxTotalUsd: 5 });
  });

  it("says what a build writes, and never what it costs or how long it takes", async () => {
    openPlan(response());
    await heading();
    expect(
      screen.getByText(/^This writes 7 lessons in 2 stages and uses your agent plan's allowance/),
    ).toBeTruthy();
    const text = document.querySelector("main")?.textContent ?? "";
    expect(text).not.toMatch(/[$€£]|\d+ (minutes|hours)/);
  });

  it("counts only what is left", async () => {
    openPlan(response({ plan: started }));
    await heading();
    expect(screen.getByText(/^This writes 3 lessons in 2 stages/)).toBeTruthy();
  });

  it.each([
    ["with lessons from before", started.parts, "This writes 3 lessons in 2 stages"],
    [
      "with nothing left to write",
      started.parts.map((item) => ({ ...item, state: "done" as const, done: item.lessons })),
      undefined,
    ],
  ])("counts only what is left of a draft %s", async (_name, parts, text) => {
    openPlan(response({ plan: { parts } }));
    await heading();
    expect(button("Approve and build")).toBeTruthy();
    const cost = screen.queryByText(/^This writes/);
    if (text === undefined) expect(cost).toBeNull();
    else expect(cost?.textContent).toContain(text);
  });

  it.each([
    [
      { approval: { withoutSource: ["soil", "air"], unusableSites: [] } },
      "2 topics have no source. Add a page or remove them before you approve.",
    ],
    [
      { approval: { withoutSource: ["soil"], unusableSites: [] } },
      "1 topic has no source. Add a page or remove it before you approve.",
    ],
    [
      { approval: { withoutSource: [], unusableSites: ["localhost"] } },
      "This plan can't be approved yet. See what needs your attention above.",
    ],
    [
      { chapters: [], size: { ...plan.size, topics: 0 } },
      "This plan can't be approved yet. See what needs your attention above.",
    ],
  ])("is blocked, with the reason: %j", async (changed, reason) => {
    const { sent } = open(response({ plan: changed }));
    await heading();
    expect(screen.getByText(reason)).toBeTruthy();
    expect(button("Approve and build").disabled).toBe(true);
    fireEvent.submit(button("Approve and build").form as HTMLFormElement);
    expect(sent()).toEqual([]);
  });

  it("needs the learner's agreement to a Git folder", async () => {
    const { sent } = open(response({ needsGitConsent: true }));
    await heading();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button("Approve and build"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.[1].flags).toEqual({ gitInit: true });
  });

  it("explains a build that is refused", async () => {
    open(response(), {
      start: () =>
        Response.json({ error: { code: "build_running", message: "private" } }, { status: 409 }),
    });
    await heading();
    fireEvent.click(button("Approve and build"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "This course is already being built.",
    );
  });
});

describe("a build on the plan page", () => {
  it.each([
    ["running", null, "Writing your course", "Building"],
    ["waiting", "course_busy", "Another task is using this course", "Waiting"],
    ["paused", "review", "This stage is ready to read", "Approved"],
    ["paused", "usage_limit", "Your agent has reached its usage limit", "Approved"],
    ["paused", "spending_limit", "The build reached the limit you set", "Approved"],
    ["stopped", "interrupted", "The build ended early", "Approved"],
    ["stopped", "repeated_failures", "Five lessons in a row", "Approved"],
    ["stopped", "cancelled", "You stopped this build", "Approved"],
    ["stopped", null, "Something went wrong", "Approved"],
  ] as const)("that is %s (%s)", async (state, reason, text, label) => {
    openPlan(withBuild({ state, reason }));
    await heading();
    expect(document.querySelector('[data-pattern="build-status"]')?.textContent).toContain(text);
    expect(screen.getByTestId("plan-state").textContent).toBe(label);
    const active = state === "running" || state === "waiting";
    expect(screen.queryAllByRole("button", { name: "Stop building" })).toHaveLength(active ? 1 : 0);
    expect(screen.queryAllByRole("button", { name: "Continue building" })).toHaveLength(
      active ? 0 : 1,
    );
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.getAllByRole("switch", { name: PAUSE })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Open task" })).toBeTruthy();
  });

  it("can be stopped", async () => {
    const { sent } = openPlan(withBuild({ state: "running" }), {
      start: () => Response.json(jobFixture({ id: build.id, op: "build" })),
    });
    await heading();
    fireEvent.click(button("Stop building"));
    await screen.findByRole("dialog");
    fireEvent.click(button("Stop building"));
    await waitFor(() => expect(sent()[0]?.[0]).toBe(`/api/jobs/${build.id}/cancel`));
  });

  it("that could not approve the plan leaves a draft to fix", async () => {
    openPlan(
      response({
        build: { ...build, state: "stopped", reason: "approval_failed" } as typeof build,
      }),
    );
    await heading();
    expect(screen.getByText(/couldn't be approved, so nothing was written/)).toBeTruthy();
    expect(screen.getByTestId("plan-state").textContent).toBe("Draft");
    expect(button("Approve and build").disabled).toBe(false);
  });

  it("that left gaps can be tried again", async () => {
    const progress = {
      ...(build.progress as NonNullable<typeof build.progress>),
      unwritten: [{ node: "soil", topic: "Soil", depth: "Start", reason: "checks" as const }],
      unwrittenCount: 1,
    };
    openPlan(withBuild({ state: "finished", reason: "incomplete", progress }));
    await heading();
    expect(screen.getByText("1 lesson couldn't be written")).toBeTruthy();
    expect(button("Continue building").disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Try these again" })).toBeNull();
  });

  it("that finished leads to the course", async () => {
    const parts = [part("a", { state: "done", started: true, done: 4 })];
    openPlan(withBuild({ state: "finished", reason: "complete" }, { ...approved, parts }));
    await heading();
    expect(status()).toContain("Your course is ready.");
    expect(screen.getByRole("link", { name: "Open the course" }).getAttribute("href")).toBe(
      `/courses/${plan.uuid}`,
    );
    expect(screen.getByTestId("plan-state").textContent).toBe("Complete");
    expect(screen.queryByRole("switch")).toBeNull();
    expect(button("Ask for changes").disabled).toBe(false);
  });
});
