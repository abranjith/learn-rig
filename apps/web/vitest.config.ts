import react from "@vitejs/plugin-react";
import { defineProject } from "vitest/config";
import { sourceResolve } from "../../vitest.shared.ts";

export default defineProject({
  ...sourceResolve,
  plugins: [react()],
  test: { name: "web", environment: "jsdom", setupFiles: ["./test/support/setup.ts"] },
});
