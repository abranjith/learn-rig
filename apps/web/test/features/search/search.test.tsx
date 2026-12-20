import type { SearchResult } from "@learn-rig/contract";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { resultTarget } from "../../../src/features/search/result-target.js";
import { label } from "../../../src/features/search/search-dialog.js";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const result: SearchResult[number] = {
  rigUuid: rig.uuid,
  rigId: rig.id,
  nodeId: node.id,
  docType: "cheat_sheet",
  level: 0,
  bridgeId: null,
  title: "Result title",
  snippet: { text: "Learn a topic", highlights: [[8, 13]] },
};

it("links all document types to the matching reader destination", () => {
  const path = readerPath(rig.uuid, node.id);
  expect(resultTarget({ ...result, docType: "node" })).toBe(path);
  expect(resultTarget({ ...result, docType: "bridge_entry" })).toBe(`${path}#bridge`);
  expect(resultTarget({ ...result, docType: "layer", level: 1 })).toBe(`${path}/1`);
  expect(resultTarget(result)).toBe(`${path}/0?panel=cheatsheet`);
});

it("debounces search, highlights results and opens the selected cheat sheet", async () => {
  const fetcher = fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/search") return Response.json([result]);
    if (url.pathname.endsWith("/flags")) return Response.json([]);
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    if (url.pathname.includes("/nodes/")) return Response.json(node);
    return Response.json(url.pathname === "/api/rigs" ? { rigs: [], unreadable: [] } : detail);
  });
  const { router, container } = renderShell();
  fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
  const input = await screen.findByRole("combobox", { name: "Search" });
  const user = userEvent.setup();
  await user.type(input, "t");
  expect(fetcher.mock.calls.some(([url]) => url.pathname === "/api/search")).toBe(false);
  await user.type(input, "op");
  expect(await screen.findByRole("option", { name: /Result title/ })).toBeTruthy();
  expect(screen.getByText(rig.id)).toBeTruthy();
  expect(screen.getByText("topic").tagName).toBe("MARK");
  expect(
    fetcher.mock.calls
      .filter(([url]) => url.pathname === "/api/search")
      .map(([url]) => url.searchParams.get("q")),
  ).toEqual(["top"]);
  await user.keyboard("{Enter}");
  await waitFor(() => expect(router.state.location.search).toBe("?panel=cheatsheet"));
  expect(await screen.findByRole("dialog", { name: "Cheat sheet" })).toBeTruthy();
  expect(container.querySelector("script")).toBeNull();
});

it("supports Meta+K and slash and ignores shortcuts from outside text fields", async () => {
  fakeApi((url) =>
    Response.json(url.pathname === "/api/settings" ? settings : { rigs: [], unreadable: [] }),
  );
  renderShell();
  const outside = document.createElement("input");
  document.body.append(outside);
  try {
    fireEvent.keyDown(outside, { key: "k", metaKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(document.body, { key: "/" });
    const search = await screen.findByRole("combobox", { name: "Search" });
    fireEvent.keyDown(search, { key: "k", metaKey: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    expect(await screen.findByRole("dialog", { name: "Search" })).toBeTruthy();
  } finally {
    outside.remove();
  }
});
it("uses available course labels or a numbered depth", () => {
  const hit = { ...result, docType: "layer" as const, level: 1 };
  expect(label(hit, detail.manifest.levels)).toBe("Lesson · Explore");
  expect(label(hit)).toBe("Lesson · Depth 2");
});
