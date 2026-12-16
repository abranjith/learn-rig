import { localDay } from "@learn-rig/store";
import { expect, it } from "vitest";

it.each([
  ["2026-11-09T09:59:00Z", "2026-11-08"],
  ["2026-11-09T10:00:00Z", "2026-11-09"],
  ["2026-01-01T06:00:00Z", "2025-12-31"],
  ["2026-03-08T08:59:00Z", "2026-03-07"],
  ["2026-03-08T09:00:00Z", "2026-03-08"],
])("computes the learning day for %s", (at, expected) => {
  expect(localDay(new Date(at), 4, "America/Chicago")).toBe(expected);
});
