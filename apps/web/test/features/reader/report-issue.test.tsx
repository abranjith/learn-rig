import { fireEvent, screen, within } from "@testing-library/react";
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
  fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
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
