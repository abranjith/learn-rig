import { screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { detail, fakeApi, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

it.each(["next", "done", "bogus"])("handles a requested operation (%s)", async (mode) => {
  const fetcher = fakeApi((u) =>
    Response.json(
      u.pathname.endsWith("settings")
        ? settings
        : u.pathname.endsWith("flags")
          ? []
          : u.pathname.includes("jobs")
            ? []
            : mode === "done"
              ? { ...detail, phases: [] }
              : detail,
    ),
  );
  const { router } = renderShell(
    `/courses/${detail.uuid}/tools?op=${mode === "bogus" ? mode : "next"}`,
  );
  await screen.findByText("Write and improve");
  if (mode !== "bogus") await waitFor(() => expect(router.state.location.search).toBe(""));
  if (mode === "next")
    expect(await screen.findByRole("dialog", { name: "Write the next stage" })).toBeTruthy();
  else expect(screen.queryByRole("dialog")).toBeNull();
  if (mode === "done")
    expect((await screen.findAllByText("All stages are done")).length).toBeGreaterThan(1);
  expect(fetcher.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
});
it("shares the course not found screen", async () => {
  fakeApi((u) =>
    u.pathname.endsWith("settings") ? Response.json(settings) : Response.json({}, { status: 404 }),
  );
  renderShell("/courses/gone/tools");
  expect(await screen.findByText("Course not found")).toBeTruthy();
});

it("orders the available tools and omits empty sections", async () => {
  fakeApi((u) =>
    Response.json(
      u.pathname.endsWith("settings")
        ? settings
        : u.pathname.endsWith("flags")
          ? []
          : u.pathname.includes("jobs")
            ? []
            : detail,
    ),
  );
  renderShell(`/courses/${detail.uuid}/tools`);
  await screen.findByText("Write and improve");
  await waitFor(() => expect(screen.queryByText("Recent tasks")).toBeNull());
  expect(screen.getByRole("link", { name: "Open the plan" }).getAttribute("href")).toBe(
    `/courses/${detail.uuid}/plan`,
  );
  expect([...document.querySelectorAll("main h2")].map((h) => h.textContent)).toEqual([
    "Plan",
    "Write and improve",
    "Next stage",
  ]);
});
