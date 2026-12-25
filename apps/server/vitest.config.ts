import { defineProject } from "vitest/config";
import { sharedTest, sourceResolve } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  test: {
    ...sharedTest(import.meta.url),
    name: "server",
    environment: "node",
    // Some server tests run git in temp repositories, which is slow on Windows under a full run.
    testTimeout: 30_000,
  },
});
