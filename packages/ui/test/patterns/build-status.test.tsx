import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUILD_STATE_STYLE,
  type BuildRunState,
  BuildStatus,
  DEFAULT_BUILD_STATUS_LABELS,
} from "../../src/index.ts";

afterEach(cleanup);
const STATES = Object.keys(BUILD_STATE_STYLE) as BuildRunState[];

describe("BuildStatus", () => {
  it.each(STATES)("shows %s as text, an icon and one badge", (state) => {
    const { container } = render(<BuildStatus state={state} heading="A course" />);
    const badges = container.querySelectorAll('[data-slot="badge"]');
    expect(badges).toHaveLength(1);
    expect(badges[0]?.textContent).toBe(DEFAULT_BUILD_STATUS_LABELS.state[state]);
    expect(badges[0]?.querySelector("svg")).not.toBeNull();
    // A build runs for hours, so nothing may move all that time.
    expect(container.querySelector('[class*="animate-"]')).toBeNull();
  });

  it("announces the heading and the state, not the progress", () => {
    render(
      <BuildStatus
        state="running"
        heading="Writing your course"
        progress={{ done: 3, total: 9, text: "3 of 9 lessons", detail: "Flashcards for 1 topic" }}
        now="Writing one"
        timeLeft="About an hour"
        hint="Keep this open."
      />,
    );
    const region = screen.getByRole("status");
    expect(
      within(region).getByRole("heading", { level: 2, name: "Writing your course" }),
    ).toBeTruthy();
    expect(region.textContent).toBe("Writing your courseRunning");
    for (const text of ["3 of 9 lessons", "Flashcards for 1 topic", "Writing one", "About an hour"])
      expect(screen.getByText(text)).toBeTruthy();
  });

  it("names the bar and clamps its value", () => {
    const { rerender } = render(
      <BuildStatus state="running" heading="x" progress={{ done: 12, total: 9, text: "All" }} />,
    );
    const bar = screen.getByRole("progressbar", { name: "All" });
    expect(bar.getAttribute("aria-valuenow")).toBe("9");
    expect(bar.getAttribute("aria-valuemax")).toBe("9");
    rerender(
      <BuildStatus state="running" heading="x" progress={{ done: 0, total: 0, text: "None" }} />,
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByText("None")).toBeTruthy();
  });

  it("lists problems with their reasons, and nothing for an empty list", () => {
    const items = [{ id: "a", label: "Topic", reason: "No source." }];
    const { rerender } = render(
      <BuildStatus
        state="finished"
        heading="x"
        problems={{ title: "1 lesson", items, more: "And 4 more" }}
      />,
    );
    expect(screen.getByRole("listitem").textContent).toBe("TopicNo source.");
    expect(screen.getByRole("heading", { level: 3, name: "1 lesson" })).toBeTruthy();
    expect(screen.getByText("And 4 more")).toBeTruthy();
    rerender(<BuildStatus state="finished" heading="x" problems={{ title: "None", items: [] }} />);
    expect(screen.queryByText("None")).toBeNull();
  });

  it("takes its words from outside", () => {
    render(
      <BuildStatus
        state="paused"
        heading="x"
        labels={{ state: { ...DEFAULT_BUILD_STATUS_LABELS.state, paused: "Pausiert" } }}
        controls={<span>switch</span>}
        actions={<button type="button">Continue</button>}
      />,
    );
    expect(screen.getByText("Pausiert")).toBeTruthy();
    expect(screen.getByText("switch")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
  });
});
