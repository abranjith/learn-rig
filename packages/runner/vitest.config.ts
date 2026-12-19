import { configDefaults, defineProject } from "vitest/config";
import { sourceResolve, workerLimits } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  test: {
    ...workerLimits,
    name: "runner",
    environment: "node",
    // Pipeline tests run git in temp repositories, which is slow on Windows under a full run.
    testTimeout: 30_000,
    // Live tests need a real, logged-in Claude Code and never run in CI (`pnpm test:live`).
    exclude: [...configDefaults.exclude, "test/live/**"],
  },
});
