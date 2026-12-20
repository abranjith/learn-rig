import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { detail, fakeApi, mastery, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const proposed = { ...detail, curriculum: { ...detail.curriculum, status: "proposed" } };

function serve(nodes: Record<string, string>) {
  return fakeApi(
    (url) => {
      if (url.pathname === "/api/settings") return Response.json(settings);
      if (url.pathname.endsWith("/mastery")) return Response.json({ ...mastery, nodes });
      if (url.pathname === "/api/today") return new Response(null, { status: 404 });
      if (url.pathname.endsWith("/flags")) return Response.json([]);
      return Response.json(proposed);
    },
    { progress: false },
  );
}

it("shows each topic's served mastery state", async () => {
  const fetcher = serve({ "first-topic": "checked" });
  renderShell(`/courses/${rig.uuid}/tools`);
  const link = await screen.findByRole("link", { name: "First topic" });
  const row = link.closest("li") as HTMLElement;
  await waitFor(() => expect(within(row).getByText("Answered")).toBeTruthy());
  expect(fetcher.mock.calls.some(([url]) => url.pathname === `/api/rigs/${rig.uuid}/mastery`)).toBe(
    true,
  );
});

it("shows unseen for a topic missing from the response", async () => {
  serve({});
  renderShell(`/courses/${rig.uuid}/tools`);
  const link = await screen.findByRole("link", { name: "First topic" });
  const row = link.closest("li") as HTMLElement;
  expect(within(row).getByText("New")).toBeTruthy();
});
