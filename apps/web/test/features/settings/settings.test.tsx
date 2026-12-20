import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { fakeApi, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

it("patches one appearance setting at a time and caches persisted values", async () => {
  let state = settings;
  const fetcher = fakeApi((url, init) => {
    if (url.pathname === "/api/rigs") return Response.json({ rigs: [], unreadable: [] });
    if (init.method === "PATCH") state = { ...state, ...JSON.parse(String(init.body)) };
    return Response.json(state);
  });
  renderShell("/settings");
  fireEvent.click(await screen.findByRole("radio", { name: "Graphite" }));
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
  fireEvent.click(screen.getByRole("switch", { name: "Game elements" }));
  await waitFor(() =>
    expect(JSON.parse(localStorage.getItem("learn-rig.appearance") ?? "{}")).toEqual({
      theme: "dark",
      calm: true,
    }),
  );
  expect(document.documentElement.dataset.calm).toBe("true");
  expect(
    fetcher.mock.calls.filter(([, init]) => init.method === "PATCH").map(([, init]) => init.body),
  ).toEqual(['{"theme":"dark"}', '{"calmMode":true}']);
});

it("rolls back a failed theme change", async () => {
  fakeApi((url, init) => {
    if (url.pathname === "/api/rigs") return Response.json({ rigs: [], unreadable: [] });
    return init.method === "PATCH"
      ? Response.json({ error: { code: "invalid_request", message: "Invalid" } }, { status: 422 })
      : Response.json({ ...settings, theme: "light" });
  });
  renderShell("/settings");
  fireEvent.click(await screen.findByRole("radio", { name: "Graphite" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(document.documentElement.dataset.theme).toBe("light");
});
it("opens the glossary on demand", async () => {
  fakeApi((url) =>
    Response.json(url.pathname === "/api/rigs" ? { rigs: [], unreadable: [] } : settings),
  );
  renderShell("/settings");
  const summary = await screen.findByText("What words mean");
  expect(summary.closest("details")?.open).toBe(false);
  fireEvent.click(summary);
  expect(summary.closest("details")?.open).toBe(true);
  expect(screen.getByText("Course").nextElementSibling?.querySelector("code")?.textContent).toBe(
    "rig",
  );
});
