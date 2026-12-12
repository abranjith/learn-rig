import { defineConfig } from "vitest/config";
import { sourceResolve } from "../../vitest.shared.ts";

/** Runs `scripts/record-claude-fixtures.ts` by hand (`pnpm record:fixtures`). Never in CI. */
export default defineConfig({
  ...sourceResolve,
  test: {
    name: "runner-record",
    environment: "node",
    include: ["scripts/record-claude-fixtures.ts"],
    testTimeout: 600_000,
    fileParallelism: false,
  },
});
