import { expect, it } from "vitest";
import { legacyTarget } from "../../src/routes/legacy.js";

it.each([
  ["/rigs/a", "/courses/a"],
  ["/rigs/a/nodes/b", "/courses/a/topics/b"],
  ["/rigs/a/nodes/b/L1", "/courses/a/topics/b/1"],
  ["/rigs/a/nodes/b/0/replay", "/courses/a/topics/b/0/replay"],
  ["/rigs/a/arena", "/courses/a/challenges"],
  ["/rigs/a/arena/x%2Fy", "/courses/a/challenges/x%2Fy"],

  ["/jobs", "/activity"],
  ["/jobs/a", "/activity/a"],
  ["/today", "/review"],
  ["/profile", "/journey"],
])("redirects %s", (path, next) =>
  expect(legacyTarget(path, "?rig=x&decision=kept", "#here")).toBe(
    `${next}?course=x&decision=kept#here`,
  ),
);
it.each(["/rigs", "//evil", "/else"])("ignores %s", (path) =>
  expect(legacyTarget(path)).toBeUndefined(),
);
it.each(["/rigs/c1/collection", "/courses/c1/stickers"])("moves %s to Journey", (path) =>
  expect(legacyTarget(path)).toBe("/journey?course=c1#stickers"),
);

it("preserves encoded identifiers and ignores malformed escapes", () => {
  expect(legacyTarget("/courses/a%2Fb/stickers")).toBe("/journey?course=a%2Fb#stickers");
  expect(legacyTarget("/courses/%XX/stickers")).toBeUndefined();
});
