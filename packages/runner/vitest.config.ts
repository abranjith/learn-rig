import { configDefaults, defineProject } from "vitest/config";
import { sourceResolve } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  test: {
    name: "runner",
    environment: "node",
    // Live tests need a real, logged-in Claude Code and never run in CI (`pnpm test:live`).
    exclude: [...configDefaults.exclude, "test/live/**"],
  },
});
