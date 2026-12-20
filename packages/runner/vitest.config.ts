import { defineProject } from "vitest/config";
import { sharedTest, sourceResolve } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  test: {
    // Live tests need a real, logged-in Claude Code and never run in CI (`pnpm test:live`).
    ...sharedTest(import.meta.url, { exclude: ["test/live/**"] }),
    name: "runner",
    environment: "node",
    // Pipeline tests run git in temp repositories, which is slow on Windows under a full run.
    testTimeout: 30_000,
  },
});
