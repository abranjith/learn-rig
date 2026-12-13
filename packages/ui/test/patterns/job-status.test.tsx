import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Button,
  formatDuration,
  formatRelative,
  JOB_STATUS_STYLE,
  type JobRunStatus,
  JobStatus,
} from "../../src/index.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const STATUSES = Object.keys(JOB_STATUS_STYLE) as JobRunStatus[];
const LABELS: Readonly<Record<JobRunStatus, string>> = {
  queued: "Queued",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  cancelled: "Cancelled",
  interrupted: "Interrupted",
};
const TONES: Readonly<Record<JobRunStatus, string>> = {
  queued: "neutral",
  running: "info",
  succeeded: "success",
  failed: "danger",
  cancelled: "neutral",
  interrupted: "warning",
};

const START = new Date("2026-05-01T10:00:00Z");

describe("formatDuration", () => {
  it.each([
    [0, "0s"],
    [999, "0s"],
    [42_000, "42s"],
    [185_000, "3m 05s"],
    [3_720_000, "1h 02m"],
    [-5000, "0s"],
    [Number.NaN, "0s"],
    [Number.POSITIVE_INFINITY, "0s"],
  ])("formats %s ms as %s", (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });
});

describe("formatRelative", () => {
  it.each([
    [-5 * 60_000, "5 minutes ago"],
    [-2 * 3_600_000, "2 hours ago"],
    [-86_400_000, "yesterday"],
    [-10_000, "10 seconds ago"],
    [0, "now"],
    [30 * 60_000, "in 30 minutes"],
  ])("formats an offset of %s ms as %s", (offset, expected) => {
    expect(formatRelative(new Date(START.getTime() + offset), START, "en-US")).toBe(expected);
  });
});

describe("JobStatus", () => {
  it.each(STATUSES)("renders %s with its label and tone", (status) => {
    const { container } = render(<JobStatus op="layer generate" status={status} />);
    expect(screen.getByText(LABELS[status])).toBeTruthy();
    const badge = container.querySelector('[data-slot="badge"]');
    expect(badge?.getAttribute("data-tone")).toBe(TONES[status]);
    expect(container.firstElementChild?.getAttribute("data-status")).toBe(status);
  });

  it("is a live status region", () => {
    render(<JobStatus op="layer generate" status="queued" />);
    expect(screen.getByRole("status").textContent).toContain("layer generate");
  });

  it("spins the loading icon only while running", () => {
    const { container, rerender } = render(<JobStatus op="x" status="running" />);
    expect(container.querySelector(".animate-spin-token")).not.toBeNull();
    rerender(<JobStatus op="x" status="succeeded" />);
    expect(container.querySelector(".animate-spin-token")).toBeNull();
  });

  it("shows determinate progress while running", () => {
    render(<JobStatus op="x" status="running" progress={{ done: 3, total: 7 }} />);
    const bar = screen.getByRole("progressbar", { name: "3 of 7 steps" });
    expect(bar.getAttribute("aria-valuenow")).toBe("3");
    expect(bar.getAttribute("aria-valuemax")).toBe("7");
  });

  it("hides progress when not running or when the total is zero", () => {
    const { rerender } = render(
      <JobStatus op="x" status="succeeded" progress={{ done: 7, total: 7 }} />,
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
    rerender(<JobStatus op="x" status="running" progress={{ done: 0, total: 0 }} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("clamps progress beyond the total", () => {
    render(<JobStatus op="x" status="running" progress={{ done: 9, total: 4 }} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("4");
  });

  it("computes the elapsed time from the injected now, with no real clock", () => {
    const clock = vi.spyOn(Date, "now");
    const { container } = render(
      <JobStatus
        op="x"
        status="running"
        startedAt={START}
        now={new Date(START.getTime() + 185_000)}
      />,
    );
    expect(container.querySelector('[data-part="timing"]')?.textContent).toBe("Running for 3m 05s");
    expect(clock).not.toHaveBeenCalled();
  });

  it("shows the total time and when it ended for finished jobs", () => {
    const { container } = render(
      <JobStatus
        op="x"
        status="succeeded"
        startedAt="2026-05-01T10:00:00Z"
        endedAt="2026-05-01T10:01:30Z"
        now="2026-05-01T10:06:30Z"
        locale="en-US"
      />,
    );
    expect(container.querySelector('[data-part="timing"]')?.textContent).toBe(
      "Took 1m 30s · 5 minutes ago",
    );
  });

  it("falls back to the clock when now is omitted", () => {
    vi.useFakeTimers({ now: START.getTime() + 42_000 });
    const { container } = render(<JobStatus op="x" status="running" startedAt={START} />);
    expect(container.querySelector('[data-part="timing"]')?.textContent).toBe("Running for 42s");
  });

  it("shows no timing without a start, or for queued jobs, or with an invalid date", () => {
    const { container, rerender } = render(<JobStatus op="x" status="running" />);
    expect(container.querySelector('[data-part="timing"]')).toBeNull();
    rerender(<JobStatus op="x" status="queued" startedAt={START} now={START} />);
    expect(container.querySelector('[data-part="timing"]')).toBeNull();
    rerender(<JobStatus op="x" status="running" startedAt="not a date" now={START} />);
    expect(container.querySelector('[data-part="timing"]')).toBeNull();
  });

  it.each([
    ["pending", "Changes pending: Keep or Revert"],
    ["kept", "Changes kept"],
    ["reverted", "Changes reverted"],
  ] as const)("shows the %s decision", (decision, label) => {
    const { container } = render(<JobStatus op="x" status="succeeded" decision={decision} />);
    expect(screen.getByText(label)).toBeTruthy();
    expect(container.firstElementChild?.getAttribute("data-decision")).toBe(decision);
  });

  it("renders no decision line without a decision", () => {
    const { container } = render(<JobStatus op="x" status="succeeded" />);
    expect(container.querySelector('[data-part="decision"]')).toBeNull();
  });

  it("renders the message and the actions slot", () => {
    render(
      <JobStatus
        op="x"
        status="succeeded"
        decision="pending"
        message="2 files changed"
        actions={
          <>
            <Button size="sm">Keep</Button>
            <Button size="sm" variant="outline">
              Revert
            </Button>
          </>
        }
      />,
    );
    expect(screen.getByText("2 files changed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Revert" })).toBeTruthy();
  });

  it("accepts partial custom labels", () => {
    render(
      <JobStatus
        op="x"
        status="failed"
        decision="kept"
        labels={{ status: { failed: "Fehlgeschlagen" } }}
      />,
    );
    expect(screen.getByText("Fehlgeschlagen")).toBeTruthy();
    expect(screen.getByText("Changes kept")).toBeTruthy();
  });
});
