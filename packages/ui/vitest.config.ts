import { defineProject } from "vitest/config";
import { sharedTest, sourceResolve } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  test: {
    ...sharedTest(import.meta.url, { setupFiles: ["./test/setup.ts"] }),
    name: "ui",
    environment: "jsdom",
  },
});
