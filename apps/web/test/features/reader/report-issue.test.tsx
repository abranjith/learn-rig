import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

it("sends the displayed layer hash and offers to reload stale content", async () => {
  let layers = 0;
  const fetcher = fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.endsWith("/flags"))
      return Response.json({ error: { code: "stale_content", message: "Stale" } }, { status: 409 });
    if (url.pathname.includes("/layers/")) {
      layers++;
      return Response.json(layer);
    }
    return Response.json(url.pathname.includes("/nodes/") ? node : detail);
  });
  renderShell(readerPath(rig.uuid, node.id));
  const icon = await screen.findByRole("button", { name: "Report a problem with step 1" });
  expect(screen.getByRole("button", { name: "Report a problem with step 2" })).toBeTruthy();
  fireEvent.click(icon);
  const dialog = screen.getByRole("dialog", { name: "Report a problem" });
  expect(within(dialog).getByText("Step 1 · First topic")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("radio", { name: "Unclear" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Send report" }));
  const reload = await within(dialog).findByRole("button", { name: "Reload" });
  expect(
    JSON.parse(String(fetcher.mock.calls.find(([, init]) => init.method === "POST")?.[1].body)),
  ).toEqual({
    nodeId: node.id,
    contentHash: layer.contentHash,
    reason: "unclear",
    target: { type: "beat", level: 0, blockId: "opening" },
  });
  fireEvent.click(reload);
  expect(layers).toBe(2);
});

it("returns focus to the step's report icon and marks a reported step", async () => {
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.endsWith("/flags"))
      return Response.json([
        {
          nodeId: node.id,
          nodeTitle: node.title,
          level: 0,
          bridgeId: null,
          contentHash: layer.contentHash,
          flags: [
            {
              id: 1,
              nodeId: node.id,
              target: { type: "beat", level: 0, blockId: "closing" },
              reason: "unclear",
              note: null,
              createdAt: 1,
            },
          ],
        },
      ]);
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    return Response.json(url.pathname.includes("/nodes/") ? node : detail);
  });
  renderShell(readerPath(rig.uuid, node.id));
  const icon = await screen.findByRole("button", { name: "Report a problem with step 2" });
  expect(await screen.findByText("Reported")).toBeTruthy();
  const closing = document.querySelector('[data-beat="closing"]');
  expect(closing?.textContent).toContain("Reported");
  expect(document.querySelector('[data-beat="opening"]')?.textContent).not.toContain("Reported");
  icon.focus();
  fireEvent.click(icon);
  const dialog = screen.getByRole("dialog", { name: "Report a problem" });
  expect(within(dialog).getByText("Step 2 · First topic")).toBeTruthy();
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(icon));
});
