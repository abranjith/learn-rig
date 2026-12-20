import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

function configure() {
  localStorage.setItem("learn-rig.reader-mode", "scroll");
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json({ ...settings, calmMode: true });
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    return Response.json(
      url.pathname.includes("/nodes/")
        ? { ...node, layers: [...node.layers, { ...node.layers[0], level: 1, levelId: "L1" }] }
        : detail,
    );
  });
}

it("pushes a deeper level, focuses its heading and keeps the shallower section collapsed", async () => {
  configure();
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  const { router } = renderShell(readerPath(rig.uuid, node.id, "L0"));
  fireEvent.click(await screen.findByRole("link", { name: "Go deeper · Explore" }));
  const deeper = await screen.findByRole("heading", { name: "Explore" });
  await waitFor(() => expect(document.activeElement).toBe(deeper));
  expect(scroll).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
  expect(screen.getByRole("button", { name: /Start/ }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByRole("link", { name: "Explore" }).getAttribute("aria-current")).toBe("page");
  expect(router.state.location.pathname).toBe(readerPath(rig.uuid, node.id, "L1"));
  await act(() => router.navigate(-1));
  expect(await screen.findByRole("heading", { name: "Start" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Explore" })).toBeNull();
});

it("stacks levels on a direct deep link", async () => {
  configure();
  renderShell(readerPath(rig.uuid, node.id, "L1"));
  expect(await screen.findByRole("button", { name: /Start/ })).toBeTruthy();
  expect(await screen.findByRole("heading", { name: "Explore" })).toBeTruthy();
});
