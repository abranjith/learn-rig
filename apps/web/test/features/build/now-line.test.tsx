import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  NOW_LINE_INTERVAL,
  NowLine,
  type NowState,
  nowFromWork,
  nowText,
  scopeLabel,
} from "../../../src/features/build/now-line.js";
import { detail } from "../../support/fake-api.js";

const writing: NowState = {
  action: "writing",
  topic: "Subnets",
  depth: "Overview",
  site: null,
  others: 0,
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it.each([
  [{}, "Writing Subnets (Overview)"],
  [{ depth: null }, "Writing Subnets"],
  [{ action: "reading" }, "Reading sources for Subnets (Overview)"],
  [{ action: "reading", site: "a.example" }, "Reading a.example for Subnets (Overview)"],
  [{ action: "checking" }, "Checking Subnets (Overview)"],
  [{ action: "retrying" }, "Trying Subnets (Overview) again"],
  [{ action: "saving" }, "Saving Subnets (Overview)"],
  [{ others: 2 }, "Writing Subnets (Overview) · 2 more in progress"],
] as const)("describes %o", (change, text) => {
  expect(nowText({ ...writing, ...change })).toBe(text);
});

it("shows a new text at most every two seconds, and only the last one", () => {
  const { rerender } = render(<NowLine now={writing} />);
  rerender(<NowLine now={{ ...writing, action: "checking" }} />);
  rerender(<NowLine now={{ ...writing, action: "saving" }} />);
  expect(screen.getByTestId("now-line").textContent).toBe("Writing Subnets (Overview)");
  act(() => void vi.advanceTimersByTime(NOW_LINE_INTERVAL));
  expect(screen.getByTestId("now-line").textContent).toBe("Saving Subnets (Overview)");
  rerender(<NowLine now={null} />);
  act(() => void vi.advanceTimersByTime(NOW_LINE_INTERVAL));
  expect(screen.getByTestId("now-line").textContent).toBe("Getting the next stage ready");
});

it("names topics from the course and falls back to the scope", () => {
  expect(scopeLabel("node:first-topic/L1", detail)).toBe("First topic (Explore)");
  expect(scopeLabel("node:first-topic/cards", detail)).toBe("First topic");
  expect(scopeLabel("node:gone/L1", detail)).toBe("gone/L1");
  expect(scopeLabel("node:first-topic/L1", undefined)).toBe("first-topic/L1");
  expect(nowFromWork({ action: "writing", scope: "curriculum", others: 0 }, detail)).toMatchObject({
    topic: "curriculum",
    depth: null,
    site: null,
  });
});
