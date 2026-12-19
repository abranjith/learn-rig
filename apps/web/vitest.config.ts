import react from "@vitejs/plugin-react";
import { defineProject } from "vitest/config";
import { sourceResolve, workerLimits } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  plugins: [react()],
  test: {
    ...workerLimits,
    name: "web",
    environment: "jsdom",
    setupFiles: ["./test/support/setup.ts"],
  },
});
