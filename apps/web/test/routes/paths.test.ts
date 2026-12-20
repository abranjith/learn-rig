import { expect, it } from "vitest";
import * as p from "../../src/routes/paths.js";

it("encodes each segment", () => {
  expect(p.topic("a/b", "x #")).toBe("/courses/a%2Fb/topics/x%20%23");
  expect(p.replay("a", "x", 0)).toBe("/courses/a/topics/x/0/replay");
  expect(p.activityTask("a/b")).toBe("/activity/a%2Fb");
  expect(p.challenge("a", "x?", 2)).toBe("/courses/a/challenges/x%3F?attempt=2");
});
