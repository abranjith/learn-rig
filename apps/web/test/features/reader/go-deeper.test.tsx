import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const deeperLayer = {
  ...layer,
  body: {
    ...layer.body,
    hunches: [],
    beats: [{ id: "deep", blocks: layer.body.beats[0]?.blocks ?? [], cite: [] }],
  },
};

function configure() {
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json({ ...settings, calmMode: true });
    if (url.pathname.endsWith("/layers/L1")) return Response.json(deeperLayer);
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    return Response.json(
      url.pathname.includes("/nodes/")
        ? { ...node, layers: [...node.layers, { ...node.layers[0], level: 1, levelId: "L1" }] }
        : detail,
    );
  });
}

const current = (name: string) =>
  screen.getByRole("link", { name }).getAttribute("aria-current") === "page";

it("opens the deeper depth on its own page, focuses the title and leaves Back alone", async () => {
  configure();
  const { router } = renderShell(readerPath(rig.uuid, node.id, "L0"));
  fireEvent.click(await screen.findByRole("link", { name: "Go deeper · Explore" }));
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(readerPath(rig.uuid, node.id, "L1")),
  );
  const title = screen.getByRole("heading", { level: 1, name: node.title });
  await waitFor(() => expect(document.activeElement).toBe(title));
  expect(current("Explore")).toBe(true);
  expect(await screen.findByText("Learn · 1 step")).toBeTruthy();
  expect(screen.queryByText("What happens next?")).toBeNull();
  title.blur();
  await act(() => router.navigate(-1));
  expect(await screen.findByText("What happens next?")).toBeTruthy();
  expect(current("Start")).toBe(true);
  expect(document.activeElement).not.toBe(screen.getByRole("heading", { level: 1 }));
});

it("switches depth with the depth switcher", async () => {
  configure();
  const { router } = renderShell(readerPath(rig.uuid, node.id, "L1"));
  expect(await screen.findByText("Learn · 1 step")).toBeTruthy();
  expect(screen.queryByText("What happens next?")).toBeNull();
  const nav = within(screen.getByRole("navigation", { name: "Depth" }));
  fireEvent.click(nav.getByRole("link", { name: "Start" }));
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(readerPath(rig.uuid, node.id, "L0")),
  );
  expect(await screen.findByText("What happens next?")).toBeTruthy();
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })),
  );
});
