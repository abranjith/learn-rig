import { defineConfig } from "vitest/config";
import { sourceResolve } from "../../vitest.shared.ts";

/** Opt-in live tests against the real `claude` (`pnpm test:live`). Never part of CI. */
export default defineConfig({
  ...sourceResolve,
  test: {
    name: "runner-live",
    environment: "node",
    include: ["test/live/**/*.live.test.ts"],
    testTimeout: 180_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    sequence: { concurrent: false },
  },
});
