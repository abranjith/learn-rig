import { defineProject } from "vitest/config";
import { sourceResolve } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  test: { name: "ui", environment: "jsdom", setupFiles: ["./test/setup.ts"] },
});
