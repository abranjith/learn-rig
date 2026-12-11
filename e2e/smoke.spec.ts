import { expect, test } from "@playwright/test";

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
