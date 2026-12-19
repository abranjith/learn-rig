import { defineProject } from "vitest/config";
import { sourceResolve, workerLimits } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  // Many tests run git in temp repositories, which is slow on Windows under a full parallel run.
  test: { ...workerLimits, name: "cli", environment: "node", testTimeout: 30_000 },
});
