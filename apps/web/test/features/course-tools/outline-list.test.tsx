import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

it("defaults to topics for a proposal and reveals retired nodes on request", async () => {
  fakeApi((url) =>
    Response.json(
      url.pathname === "/api/settings"
        ? settings
        : {
            ...detail,
            curriculum: { ...detail.curriculum, status: "proposed" },
          },
    ),
  );
  renderShell(`/courses/${rig.uuid}/tools`);
  await screen.findByText("First topic");
  expect(screen.getByRole("link", { name: "First topic" }).getAttribute("href")).toContain(
    "/first-topic/0",
  );
  expect(document.body.textContent).not.toMatch(/\bL\d\b/);
  expect(screen.getByText("Explore · Not written yet")).toBeTruthy();
  expect(screen.queryByText("Retired topic")).toBeNull();
  expect(screen.queryByText(/ citations$/)).toBeNull();
  expect(screen.getByRole("link", { name: "Open the plan" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /approve/i })).toBeNull();
  fireEvent.click(screen.getByRole("switch", { name: "Show removed topics" }));
  expect(screen.getByRole("link", { name: "Retired topic" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Next stage" })).toBeTruthy();
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
  expect(screen.queryByText(/problems in this rig/)).toBeNull();
});

it.each(["invalid", "missing", "incompatible", "unregistered"])(
  "shows diagnostics for a %s rig",
  async (availability) => {
    fakeApi((url) =>
      Response.json(
        url.pathname === "/api/settings"
          ? settings
          : {
              ...rig,
              availability,
              problems: {
                errors: 1,
                warnings: 0,
                sample: [
                  {
                    severity: "error",
                    code: "test.invalid",
                    file: "rig.yaml",
                    line: 3,
                    field: "title",
                    message: "Invalid title",
                  },
                ],
              },
            },
      ),
    );
    renderShell(`/courses/${rig.uuid}/tools`);
    expect(await screen.findByText(/Invalid title/)).toBeTruthy();
    expect(screen.getByText("rig.yaml:3")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Write the next stage" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.queryByRole("tab")).toBeNull();
  },
);
