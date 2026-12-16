import { defineConfig, devices } from "@playwright/test";

const STORYBOOK_PORT = 6007;
const isCi = process.env.CI !== undefined;
const selectedProjects = process.argv.flatMap((arg, index) =>
  arg.startsWith("--project=")
    ? [arg.slice("--project=".length)]
    : arg === "--project"
      ? [process.argv[index + 1]]
      : [],
);
const includesProject = (name: string) =>
  selectedProjects.length === 0 || selectedProjects.includes(name);

/**
 * Two projects:
 * - `chromium`: shell smoke tests against a temporary `rig serve` instance.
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
  ...(includesProject("chromium") ? { globalSetup: "./e2e/serve-setup.ts" } : {}),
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
      use: devices["Desktop Chrome"],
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
  webServer: includesProject("ui")
    ? [
        {
          command: `pnpm --filter @learn-rig/ui exec vite preview --outDir storybook-static --host 127.0.0.1 --port ${STORYBOOK_PORT} --strictPort`,
          url: `http://127.0.0.1:${STORYBOOK_PORT}/iframe.html`,
          reuseExistingServer: !isCi,
          timeout: 60_000,
        },
      ]
    : [],
});
