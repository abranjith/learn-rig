import { defineProject } from "vitest/config";
import { sourceResolve, workerLimits } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  test: { ...workerLimits, name: "ui", environment: "jsdom", setupFiles: ["./test/setup.ts"] },
});
