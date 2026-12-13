import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
const STORYBOOK_PORT = 6007;
const isCi = process.env.CI !== undefined;

/**
 * Two projects:
 * - `chromium`: shell smoke tests. Until FEAT-008 adds `rig serve`, they run against the built SPA
 *   served by `vite preview`; FEAT-008/009 switch the web server and grow this into the plan §9
 *   smoke path.
 * - `ui`: design-system checks against the static Storybook build
 *   (`pnpm --filter @learn-rig/ui build-storybook` first): theme-runtime checks in a real browser
 *   and pattern screenshots in light, dark and calm. Screenshot baselines are Linux-only; see
 *   docs for regenerating them with the Playwright Docker image.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: isCi ? [["list"], ["html", { open: "never" }]] : "list",
  outputDir: "test-results",
  use: {
    trace: "retain-on-failure",
  },
  expect: {
    toHaveScreenshot: { animations: "disabled", caret: "hide", maxDiffPixels: 20 },
  },
  projects: [
    {
      name: "chromium",
      testIgnore: "ui/**",
      use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${PORT}` },
    },
    {
      name: "ui",
      testDir: "e2e/ui",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: `http://127.0.0.1:${STORYBOOK_PORT}`,
        viewport: { width: 1024, height: 768 },
        deviceScaleFactor: 1,
      },
    },
  ],
  webServer: [
    {
      command: `pnpm --filter @learn-rig/web preview --port ${PORT} --strictPort`,
      url: `http://127.0.0.1:${PORT}`,
      reuseExistingServer: !isCi,
      timeout: 60_000,
    },
    {
      command: `pnpm --filter @learn-rig/ui exec vite preview --outDir storybook-static --host 127.0.0.1 --port ${STORYBOOK_PORT} --strictPort`,
      url: `http://127.0.0.1:${STORYBOOK_PORT}/iframe.html`,
      reuseExistingServer: !isCi,
      timeout: 60_000,
    },
  ],
});
