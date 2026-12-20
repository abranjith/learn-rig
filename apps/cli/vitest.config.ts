import { defineProject } from "vitest/config";
import { sharedTest, sourceResolve } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  // Many tests run git in temp repositories, which is slow on Windows under a full parallel run.
  test: { ...sharedTest(import.meta.url), name: "cli", environment: "node", testTimeout: 30_000 },
});
