import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
const isCi = process.env.CI !== undefined;

/**
 * Shell smoke tests. Until FEAT-008 adds `rig serve`, they run against the built SPA served by
 * `vite preview`; FEAT-008/009 switch the web server and grow this into the plan §9 smoke path.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: isCi ? [["list"], ["html", { open: "never" }]] : "list",
  outputDir: "test-results",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm --filter @learn-rig/web preview --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !isCi,
    timeout: 60_000,
  },
});
