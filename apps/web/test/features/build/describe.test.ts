import { BUILD_REASONS, type BuildSummary } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import {
  canContinue,
  endedText,
  hasBuildPanel,
  progressText,
  reasonText,
  timeLeftText,
  unwrittenProblems,
} from "../../../src/features/build/describe.js";
import { build } from "../../support/fake-api.js";

const progress = build.progress as NonNullable<BuildSummary["progress"]>;
const wrong = "Something went wrong. Open the task to see what happened, then try again.";

describe("reasonText", () => {
  const paused: Record<string, string> = {
    review: "This stage is ready to read. Continue when you're happy with it.",
    usage_limit: "Your agent has reached its usage limit. Continue when it's available again.",
    spending_limit: "The build reached the limit you set. Continue to allow the same amount again.",
  };
  const stopped: Record<string, string> = {
    repeated_failures:
      "Five lessons in a row couldn't be written. Open the task to see why, then continue.",
    cancelled: "You stopped this build. Everything saved so far is kept.",
    interrupted:
      "The build ended early, for example because the computer shut down. Everything saved so far is kept.",
    approval_failed:
      "The plan couldn't be approved, so nothing was written. Open the task to see why.",
  };
  it.each([...BUILD_REASONS, null])("explains %s for a build that isn't going on", (reason) => {
    const text = (state: BuildSummary["state"]) => reasonText({ state, reason, continuesAt: null });
    expect(text("paused")).toBe(paused[reason ?? ""] ?? wrong);
    expect(text("stopped")).toBe(stopped[reason ?? ""] ?? wrong);
    expect(text("running")).toBeUndefined();
    expect(text("finished")).toBeUndefined();
  });

  it("says when a waiting build goes on", () => {
    const now = new Date(2026, 11, 23, 9);
    const text = (at: Date | null, reason: BuildSummary["reason"] = "usage_limit") =>
      reasonText({ state: "waiting", reason, continuesAt: at && at.getTime() }, now);
    expect(text(new Date(2026, 11, 23, 14, 5))).toMatch(
      /^Your agent has reached its usage limit\. Writing continues by itself at .*05.*\. Keep learn-rig open\.$/,
    );
    expect(text(new Date(2026, 11, 24, 2))).toMatch(/continues by itself on .*24.* at .+\./);
    expect(text(null, "course_busy")).toBe(
      "Another task is using this course. Writing continues by itself when that task is done.",
    );
  });
});

describe("progressText", () => {
  it("counts lessons and challenges in one bar", () => {
    expect(progressText(progress)).toEqual({
      done: 83,
      total: 214,
      text: "Stage 2 of 9 · 83 of 214 lessons",
      detail: undefined,
    });
    expect(
      progressText({ ...progress, part: null, challenges: { done: 1, total: 1 } }),
    ).toMatchObject({ done: 84, total: 215, text: "83 of 214 lessons · 1 of 1 challenge" });
  });

  it.each([
    ["card", "Flashcards for 3 of 8 topics"],
    ["bridge", "Comparisons for 3 of 8 lessons"],
    ["challenge", undefined],
  ] as const)("gives a %s part its own line when the bar can't show it", (unit, detail) => {
    const { part } = progress;
    expect(progressText({ ...progress, part: part && { ...part, unit } }).detail).toBe(detail);
  });
});

it.each([
  [{ unit: "hours", min: 4, max: 6 }, "About 4 to 6 hours until the lessons are written"],
  [{ unit: "hours", min: 1, max: 1 }, "About 1 hour until the lessons are written"],
  [{ unit: "minutes", min: 20, max: 35 }, "About 20 to 35 minutes until the lessons are written"],
  [{ unit: "minutes", min: 5, max: 5 }, "About 5 minutes until the lessons are written"],
  [{ unit: "minutes", min: 0, max: 5 }, "Less than 5 minutes until the lessons are written"],
  [null, undefined],
] as const)("tells the time left for %j", (timeLeft, text) => {
  expect(timeLeftText({ ...progress, timeLeft })).toBe(text);
});

it("lists what couldn't be written, up to a limit", () => {
  const unwritten = (["checks", "budget", "source", "earlier_lesson", "other"] as const).map(
    (reason, index) => ({
      node: "topic",
      topic: "Topic",
      depth: index === 0 ? null : "Overview",
      reason,
    }),
  );
  const list = unwrittenProblems({ ...progress, unwritten, unwrittenCount: 25 });
  expect(list.title).toBe("25 lessons couldn't be written");
  expect(list.more).toBe("And 20 more");
  expect(list.items.map(({ label, reason }) => [label, reason])).toEqual([
    ["Topic", "It didn't pass the checks."],
    ["Topic (Overview)", "It needed more work than one lesson is allowed."],
    ["Topic (Overview)", "One of its sources is missing."],
    ["Topic (Overview)", "It builds on a lesson that couldn't be written."],
    ["Topic (Overview)", "Open the task for details."],
  ]);
  expect(new Set(list.items.map(({ id }) => id)).size).toBe(5);
  expect(unwrittenProblems({ ...progress, unwritten, unwrittenCount: 5 }).more).toBeUndefined();
});

it("shows a panel only when there is something to see or do", () => {
  const shown = (part: Partial<BuildSummary>, change: Partial<typeof progress> = {}) => {
    const item = { ...build, progress: { ...progress, ...change }, ...part };
    return [hasBuildPanel(item), canContinue(item)];
  };
  expect(shown({})).toEqual([true, false]);
  expect(shown({ state: "waiting" })).toEqual([true, false]);
  expect(shown({ state: "paused" })).toEqual([true, true]);
  expect(shown({ state: "paused" }, { unfinished: false })).toEqual([false, false]);
  expect(shown({ state: "stopped" })).toEqual([true, true]);
  expect(shown({ state: "stopped" }, { unfinished: false })).toEqual([false, false]);
  expect(shown({ state: "stopped", progress: null })).toEqual([false, false]);
  expect(shown({ state: "finished" })).toEqual([false, false]);
  expect(shown({ state: "finished" }, { unwrittenCount: 1 })).toEqual([true, true]);
  expect(shown({ state: "paused", latest: false })).toEqual([false, false]);
  expect(hasBuildPanel(undefined)).toBe(false);
});

it.each([
  [{ state: "finished" }, 0, "Sample topics is ready to study."],
  [{ state: "finished" }, 1, "Sample topics is ready. 1 lesson couldn't be written."],
  [{ state: "paused", reason: "review" }, 0, "Sample topics: a stage is ready for you to read."],
  [
    { state: "paused", reason: "usage_limit" },
    0,
    "Sample topics is paused because your agent reached its usage limit.",
  ],
  [
    { state: "paused", reason: "spending_limit" },
    0,
    "Sample topics is paused because the build reached the limit you set.",
  ],
  [{ state: "stopped" }, 3, "Sample topics stopped building. Open it to see why."],
  [{ state: "running" }, 0, undefined],
] as const)("announces %j with %i gaps", (part, unwrittenCount, text) => {
  expect(endedText({ ...build, ...part, progress: { ...progress, unwrittenCount } })).toBe(text);
});
