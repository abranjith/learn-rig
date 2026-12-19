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
  renderShell(`/rigs/${rig.uuid}`);
  expect((await screen.findByRole("tab", { name: "Topics" })).getAttribute("aria-selected")).toBe(
    "true",
  );
  expect(screen.getByRole("link", { name: "First topic" }).getAttribute("href")).toContain(
    "/first-topic/L0",
  );
  expect(screen.getByText("L1 · none")).toBeTruthy();
  expect(screen.queryByText("Retired topic")).toBeNull();
  expect(screen.queryByText(/ citations$/)).toBeNull();
  expect(screen.getByText("proposed")).toBeTruthy();
  fireEvent.click(screen.getByRole("switch", { name: "Show retired" }));
  expect(screen.getByRole("link", { name: "Retired topic" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Phase plan" })).toBeTruthy();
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
    renderShell(`/rigs/${rig.uuid}`);
    expect(await screen.findByText(/Invalid title/)).toBeTruthy();
    expect(screen.getByText("rig.yaml:3")).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
  },
);
