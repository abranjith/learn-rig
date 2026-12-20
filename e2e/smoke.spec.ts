import { expect, type Page, test } from "@playwright/test";

function shellUrl(): string {
  const url = process.env.LEARN_RIG_E2E_URL;
  if (!url) throw new Error("rig serve did not return a URL");
  return url;
}

test("the shell loads with its heading and no console errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    errors.push(error.message);
  });

  await page.goto(shellUrl());

  await expect(page).toHaveTitle("Learn");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Your courses" })).toBeVisible();
  await expect(page.getByTestId("rig-card")).toHaveCount(3);
  expect(new URL(page.url()).hash).toBe("");
  expect(errors).toEqual([]);
});

test("the API refuses a browser request without the token", async ({ page }) => {
  await page.goto(shellUrl());
  expect(await page.evaluate(async () => (await fetch("/api/rigs")).status)).toBe(401);
});

test("semantic token classes are styled by the built CSS", async ({ page }) => {
  await page.goto(shellUrl());
  await expect(page.getByRole("main")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.getByRole("main").locator("..")).toHaveCSS(
    "background-color",
    "rgb(236, 235, 231)",
  );
  await expect(page.getByTestId("rig-card").first()).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
});

/** Reads a custom property of the page's root element (the name is passed into the page). */
const cssVar = (page: Page, name: string) =>
  page.evaluate(
    (property) => getComputedStyle(document.documentElement).getPropertyValue(property).trim(),
    name,
  );

/** Duration in ms; the CSS minifier rewrites `200ms` as `.2s` and `0ms` as `0s`. */
const ms = (value: string) =>
  value.endsWith("ms") ? Number.parseFloat(value) : Number.parseFloat(value) * 1000;

test.describe("theme runtime", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`follows the ${scheme} system color scheme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(shellUrl());
      const html = page.locator("html");
      await expect(html).toHaveAttribute("data-theme", scheme);
      const bg = await cssVar(page, "--lr-bg");
      expect(bg).toBe(scheme === "light" ? "#ecebe7" : "#18181a");
    });
  }

  test("calm mode zeroes the motion tokens", async ({ page }) => {
    await page.goto(shellUrl());
    const html = page.locator("html");
    expect(ms(await cssVar(page, "--lr-duration-base"))).toBe(200);
    await html.evaluate((element) => element.setAttribute("data-calm", "true"));
    expect(ms(await cssVar(page, "--lr-duration-base"))).toBe(0);
  });

  test("reduced motion zeroes the motion tokens without calm mode", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(shellUrl());
    const html = page.locator("html");
    await expect(html).not.toHaveAttribute("data-calm", "true");
    expect(ms(await cssVar(page, "--lr-duration-slow"))).toBe(0);
  });

  test("every registered token resolves in the built CSS", async ({ page }) => {
    await page.goto(shellUrl());
    const { COLOR_TOKEN_NAMES, SCALAR_TOKEN_NAMES } = await import(
      "../packages/ui/src/tokens/registry.ts"
    );
    const names = [...COLOR_TOKEN_NAMES, ...SCALAR_TOKEN_NAMES].map((name) => `--lr-${name}`);
    const missing = await page.evaluate(
      (all) =>
        all.filter(
          (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() === "",
        ),
      names,
    );
    expect(missing).toEqual([]);
  });
});

test("self-hosted fonts load and nothing comes from a font CDN", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://127.0.0.1")) {
      external.push(request.url());
    }
  });
  await page.goto(shellUrl());
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    await document.fonts.load('16px "Inter Variable"');
    const display = await document.fonts.load('700 48px "Bricolage Grotesque Variable"');
    return display.length > 0 && document.fonts.check('16px "Inter Variable"');
  });
  expect(loaded).toBe(true);
  const family = await page
    .getByRole("heading", { level: 1 })
    .evaluate((element) => getComputedStyle(element).fontFamily);
  expect(family).toMatch(/^"Bricolage Grotesque Variable"/);
  expect(external).toEqual([]);
});
test("opens a lesson by name from Home", async ({ page }) => {
  await page.goto(shellUrl());
  await page.getByTestId("rig-card").getByRole("link", { name: "AWS architecture" }).click();
  await page.getByRole("radio", { name: "List" }).click();
  await page.locator('a[href*="/topics/vpc-basics/"]').click();
  await expect(
    page.getByRole("heading", { name: "Virtual private clouds", level: 1 }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Depth" })
      .getByRole("link", { name: "Overview", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});
