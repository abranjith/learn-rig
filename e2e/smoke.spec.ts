import { expect, type Page, test } from "@playwright/test";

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

  await page.goto("/");

  await expect(page).toHaveTitle("learn-rig");
  await expect(page.getByRole("heading", { level: 1, name: "learn-rig" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("semantic token classes are styled by the built CSS", async ({ page }) => {
  await page.goto("/");
  const background = await page
    .getByRole("main")
    .evaluate(
      (element) => element.ownerDocument.defaultView?.getComputedStyle(element).backgroundColor,
    );
  // bg-surface resolves to the theme's surface token, not the browser default (transparent).
  expect(background).not.toBe("rgba(0, 0, 0, 0)");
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
      await page.goto("/");
      const html = page.locator("html");
      await expect(html).toHaveAttribute("data-theme", scheme);
      const bg = await cssVar(page, "--lr-bg");
      expect(bg).toBe(scheme === "light" ? "#f6f7f9" : "#0f1115");
    });
  }

  test("calm mode zeroes the motion tokens", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    expect(ms(await cssVar(page, "--lr-duration-base"))).toBe(200);
    await html.evaluate((element) => element.setAttribute("data-calm", "true"));
    expect(ms(await cssVar(page, "--lr-duration-base"))).toBe(0);
  });

  test("reduced motion zeroes the motion tokens without calm mode", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).not.toHaveAttribute("data-calm", "true");
    expect(ms(await cssVar(page, "--lr-duration-slow"))).toBe(0);
  });

  test("every registered token resolves in the built CSS", async ({ page }) => {
    await page.goto("/");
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
  await page.goto("/");
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    await document.fonts.load('16px "Inter Variable"');
    return document.fonts.check('16px "Inter Variable"');
  });
  expect(loaded).toBe(true);
  const family = await page
    .getByRole("heading", { level: 1, name: "learn-rig" })
    .evaluate((element) => getComputedStyle(element).fontFamily);
  expect(family).toContain("Inter Variable");
  expect(external).toEqual([]);
});
