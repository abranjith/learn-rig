import { defineProject } from "vitest/config";
import { sourceResolve, workerLimits } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  test: { ...workerLimits, name: "contract", environment: "node" },
});
