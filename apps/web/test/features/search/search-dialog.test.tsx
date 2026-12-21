import type { SearchResult, Settings } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { resultTarget } from "../../../src/features/search/result-target.js";
import { isApplePlatform } from "../../../src/features/search/shortcut.js";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const hit: SearchResult[number] = {
  rigUuid: rig.uuid,
  rigId: rig.id,
  nodeId: node.id,
  docType: "cheat_sheet",
  level: 0,
  bridgeId: null,
  title: "Result title",
  snippet: { text: "Learn a topic", highlights: [[8, 13]] },
};

function api({
  results = [hit],
  searchError = false,
  initial = settings,
}: {
  results?: SearchResult;
  searchError?: boolean;
  initial?: Settings;
} = {}) {
  let current = initial;
  return fakeApi(async (url, init) => {
    const path = url.pathname;
    if (path === "/api/settings") {
      if (init.method === "PATCH") current = { ...current, ...JSON.parse(String(init.body)) };
      return Response.json(current);
    }
    if (path === "/api/search")
      return searchError
        ? Response.json({ error: { code: "internal", message: "x" } }, { status: 500 })
        : Response.json(results);
    if (path === "/api/rigs") return Response.json({ rigs: [rig], unreadable: [] });
    if (path.endsWith("/flags")) return Response.json([]);
    if (path.includes("/layers/")) return Response.json(layer);
    if (path.includes("/nodes/")) return Response.json(node);
    return Response.json(detail);
  });
}

const patches = (fetcher: ReturnType<typeof api>) =>
  fetcher.mock.calls
    .filter(([url, init]) => url.pathname === "/api/settings" && init?.method === "PATCH")
    .map(([, init]) => JSON.parse(String(init?.body)));
const searches = (fetcher: ReturnType<typeof api>) =>
  fetcher.mock.calls
    .filter(([url]) => url.pathname === "/api/search")
    .map(([url]) => url.searchParams.get("q"));

async function openSearch() {
  fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
  return screen.findByRole("combobox", { name: "Search" });
}

describe("search dialog", () => {
  it("links all document types to the matching reader destination", () => {
    const path = readerPath(rig.uuid, node.id);
    expect(resultTarget({ ...hit, docType: "node" })).toBe(path);
    expect(resultTarget({ ...hit, docType: "bridge_entry" })).toBe(`${path}#bridge`);
    expect(resultTarget({ ...hit, docType: "layer", level: 1 })).toBe(`${path}/1`);
    expect(resultTarget(hit)).toBe(`${path}/0?panel=cheatsheet`);
  });

  it("is a named native dialog with a search landmark", async () => {
    api();
    renderShell();
    await openSearch();
    const dialog = screen.getByRole("dialog", { name: "Search everything" });
    expect(dialog.tagName).toBe("DIALOG");
    expect(dialog.querySelector("search")).not.toBeNull();
    expect(within(dialog).getByRole("group", { name: "Show" })).toBeTruthy();
  });

  it("finds Switch to Graphite for 'grap', highlights it and patches the theme", async () => {
    const fetcher = api();
    renderShell();
    const input = await openSearch();
    await userEvent.type(input, "grap");
    const group = await screen.findByRole("group", { name: "Pages and actions" });
    const option = within(group).getByRole("option", { name: /Switch to Graphite/ });
    expect(within(option).getByText("Grap").tagName).toBe("MARK");
    await userEvent.click(option);
    await waitFor(() => expect(patches(fetcher)).toEqual([{ theme: "dark" }]));
    await waitFor(() => expect(document.querySelector("dialog[open]")).toBeNull());
  });

  it("shows a word's meaning and command name; Escape goes back, then closes", async () => {
    api();
    renderShell();
    const input = await openSearch();
    await userEvent.type(input, "chapter");
    const group = await screen.findByRole("group", { name: "What words mean" });
    await userEvent.click(within(group).getByRole("option", { name: /Chapter/ }));
    expect(screen.getByRole("heading", { name: "Chapter" })).toBeTruthy();
    expect(screen.getByText("A group of related topics.")).toBeTruthy();
    expect(screen.getByText("track").tagName).toBe("CODE");
    expect(screen.getByRole("link", { name: "See all words" }).getAttribute("href")).toBe(
      "/settings#words",
    );
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("heading", { name: "Chapter" })).toBeNull();
    expect(await screen.findByRole("combobox", { name: "Search" })).toBeTruthy();
    expect(document.querySelector("dialog[open]")).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(document.querySelector("dialog[open]")).toBeNull());
  });

  it("filters to one type", async () => {
    api();
    renderShell();
    const input = await openSearch();
    await userEvent.type(input, "review");
    await screen.findByRole("group", { name: "Pages and actions" });
    await userEvent.click(screen.getByRole("radio", { name: "Lessons" }));
    await screen.findByRole("option", { name: /Result title/ });
    expect(screen.queryByRole("group", { name: "Pages and actions" })).toBeNull();
    expect(screen.queryByRole("group", { name: "What words mean" })).toBeNull();
  });

  it("turns game elements off with a toast whose Undo turns them back on", async () => {
    const fetcher = api();
    renderShell();
    const input = await openSearch();
    await userEvent.type(input, "turn off");
    await userEvent.click(await screen.findByRole("option", { name: /Turn off game elements/ }));
    const message = await screen.findByText("Game elements off", { selector: "span" });
    expect(message.closest("[data-slot=toast]")).not.toBeNull();
    await waitFor(() =>
      expect(document.querySelector("[data-slot=toast-status]")?.textContent).toBe(
        "Game elements off Press F8 to undo.",
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(patches(fetcher)).toEqual([{ calmMode: true }, { calmMode: false }]),
    );
  });

  it("debounces the API, highlights a lesson and opens it", async () => {
    const fetcher = api();
    const { router } = renderShell();
    const input = await openSearch();
    await userEvent.type(input, "t");
    expect(searches(fetcher)).toEqual([]);
    await userEvent.type(input, "op");
    const option = await screen.findByRole("option", { name: /Result title/ });
    expect(within(option).getByText("topic").tagName).toBe("MARK");
    expect(within(option).getByText(rig.title)).toBeTruthy();
    expect(searches(fetcher)).toEqual(["top"]);
    await userEvent.click(option);
    await waitFor(() => expect(router.state.location.search).toBe("?panel=cheatsheet"));
    expect(router.state.location.pathname).toBe(`${readerPath(rig.uuid, node.id)}/0`);
  });

  it("selects the top result when lessons arrive after See all results, so Enter opens it", async () => {
    api({ results: [{ ...hit, docType: "node", level: null, title: "Zebra crossings" }] });
    const { router } = renderShell();
    const input = await openSearch();
    await userEvent.type(input, "zebra");
    const option = await screen.findByRole("option", { name: /Zebra crossings/ });
    await waitFor(() => expect(option.getAttribute("aria-selected")).toBe("true"));
    expect(
      screen.getByRole("option", { name: /See all results/ }).getAttribute("aria-selected"),
    ).toBe("false");
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(router.state.location.pathname.startsWith(readerPath(rig.uuid, node.id))).toBe(true),
    );
  });

  it("keeps an arrow-key choice while the list stays the same", async () => {
    api({ results: [] });
    renderShell();
    const input = await openSearch();
    await userEvent.type(input, "graphite");
    const top = await screen.findByRole("option", { name: /Switch to Graphite/ });
    await waitFor(() => expect(top.getAttribute("aria-selected")).toBe("true"));
    await userEvent.keyboard("{ArrowDown}");
    const options = screen.getAllByRole("option");
    expect(options.findIndex((option) => option.getAttribute("aria-selected") === "true")).toBe(1);
  });

  it("remembers opened searches and clears them", async () => {
    api({ results: [{ ...hit, docType: "node", level: null }] });
    renderShell();
    let input = await openSearch();
    await userEvent.type(input, "top");
    await userEvent.click(await screen.findByRole("option", { name: /Result title/ }));
    await waitFor(() => expect(document.querySelector("dialog[open]")).toBeNull());
    input = await openSearch();
    await userEvent.clear(input);
    const list = await screen.findByRole("list", { name: "Recent searches" });
    expect(within(list).getByRole("button", { name: "top" })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("learn-rig.recent-searches") ?? "[]")).toEqual(["top"]);
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("list", { name: "Recent searches" })).toBeNull();
    expect(localStorage.getItem("learn-rig.recent-searches")).toBeNull();
  });

  it("re-runs a recent search and shows suggestions on an empty query", async () => {
    localStorage.setItem("learn-rig.recent-searches", JSON.stringify(["graphite"]));
    api();
    renderShell();
    const input = (await openSearch()) as HTMLInputElement;
    expect(screen.getByText("Search lessons, courses, settings and what words mean.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dark" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "graphite" }));
    expect(input.value).toBe("graphite");
    expect(await screen.findByRole("option", { name: /Switch to Graphite/ })).toBeTruthy();
  });

  it("shows an API error in Lessons while pages still match", async () => {
    api({ searchError: true });
    renderShell();
    const input = await openSearch();
    await userEvent.type(input, "review");
    const lessons = await screen.findByRole("group", { name: "Lessons" });
    expect(await within(lessons).findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("option", { name: /Start review/ })).toBeTruthy();
  });

  it("answers a 1-character query from the client only", async () => {
    const fetcher = api();
    renderShell();
    const input = await openSearch();
    await userEvent.type(input, "h");
    expect((await screen.findAllByRole("option", { name: /Home/ }))[0]?.textContent).toContain(
      "Page",
    );
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(searches(fetcher)).toEqual([]);
    expect(screen.queryByRole("option", { name: "See all results" })).toBeNull();
  });

  it("says when nothing matches", async () => {
    api({ results: [] });
    renderShell();
    const input = await openSearch();
    await userEvent.type(input, "qqzzx");
    expect(await screen.findByText('Nothing matches "qqzzx".')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Review" })).toBeTruthy();
  });

  it("opens See all results with the query and filter", async () => {
    api();
    const { router } = renderShell();
    const input = await openSearch();
    await userEvent.type(input, "review");
    await userEvent.click(screen.getByRole("radio", { name: "Words" }));
    await userEvent.click(await screen.findByRole("option", { name: "See all results" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/search"));
    expect(router.state.location.search).toBe("?q=review&type=words");
  });

  it("keeps the query when reopened", async () => {
    api();
    renderShell();
    const input = (await openSearch()) as HTMLInputElement;
    await userEvent.type(input, "dark");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(document.querySelector("dialog[open]")).toBeNull());
    expect(((await openSearch()) as HTMLInputElement).value).toBe("dark");
  });

  it("supports Meta+K and slash and ignores shortcuts from text fields", async () => {
    api();
    renderShell();
    const outside = document.createElement("input");
    document.body.append(outside);
    try {
      fireEvent.keyDown(outside, { key: "/" });
      fireEvent.keyDown(outside, { key: "k", metaKey: true });
      expect(document.querySelector("dialog[open]")).toBeNull();
      fireEvent.keyDown(document.body, { key: "/" });
      const search = await screen.findByRole("combobox", { name: "Search" });
      fireEvent.keyDown(search, { key: "k", ctrlKey: true });
      await waitFor(() => expect(document.querySelector("dialog[open]")).toBeNull());
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
      await waitFor(() => expect(document.querySelector("dialog[open]")).not.toBeNull());
    } finally {
      outside.remove();
    }
  });
});

describe("isApplePlatform", () => {
  it.each([
    [{ userAgentData: { platform: "macOS" } }, true],
    [{ platform: "MacIntel" }, true],
    [{ platform: "iPhone" }, true],
    [{ platform: "Win32" }, false],
    [{ userAgentData: { platform: "Windows" }, platform: "MacIntel" }, false],
    [undefined, false],
  ])("%o → %s", (nav, expected) => {
    expect(isApplePlatform(nav as Navigator | undefined)).toBe(expected);
  });
});

it.each([
  ["next part", "Write the next part", "next"],
  ["author", "Go deeper", "author"],
])("navigates to confirm %s without a mutation", async (query, label, op) => {
  const fetcher = api({ results: [] });
  const { router } = renderShell();
  const visited: string[] = [];
  router.subscribe((s) => visited.push(s.location.pathname + s.location.search));
  fireEvent.change(await openSearch(), { target: { value: query } });
  const result = await screen.findByRole("option", { name: new RegExp(`${label}.*Sample topics`) });
  fireEvent.click(result);
  await waitFor(() => expect(visited).toContain(`/courses/${rig.uuid}/tools?op=${op}`));
  expect(
    fetcher.mock.calls.some(([, init]) => ["POST", "PATCH"].includes(init.method ?? "GET")),
  ).toBe(false);
});
