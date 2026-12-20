import react from "@vitejs/plugin-react";
import { defineProject } from "vitest/config";
import { sharedTest, sourceResolve } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  plugins: [react()],
  test: {
    ...sharedTest(import.meta.url, { setupFiles: ["./test/support/setup.ts"] }),
    name: "web",
    environment: "jsdom",
  },
});
