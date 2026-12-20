import type { LayerResponse } from "@learn-rig/contract";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const prose = (value: string) => ({
  kind: "prose" as const,
  node: { type: "paragraph", children: [{ type: "text", value }] },
});
const longUrl = `https://example.org/${"very-long-path-segment-".repeat(12)}`;
const rich: LayerResponse = {
  ...layer,
  problems: [
    {
      severity: "warning",
      code: "uncited",
      file: "topics/first-topic/L0.md",
      field: "beats[1]",
      message: "This step has no source.",
    },
  ],
  body: {
    ...layer.body,
    beats: [
      { id: "opening", blocks: [prose("The opening beat")], cite: ["reference"] },
      {
        id: "closing",
        blocks: [
          prose("The closing beat"),
          { kind: "analogy", familiar: "A post office", concept: "Routing", blocks: [] },
        ],
        cite: ["second"],
      },
    ],
  },
  sources: [
    ...layer.sources,
    {
      id: "second",
      via: { type: "web", tool: "read" },
      url: longUrl,
      fetchedAt: "2026-12-15T00:00:00Z",
    },
  ],
};
const bridges = [{ id: "intro", label: "Kitchens", familiar: "Kitchens" }];

function serve(
  options: { layer?: LayerResponse; bridges?: typeof bridges; activeBridge?: string } = {},
) {
  return fakeApi((url, init) => {
    if (url.pathname === "/api/settings") {
      if (init.method === "PATCH") return Response.json(settings);
      return Response.json(
        options.activeBridge
          ? { ...settings, rigs: { [rig.uuid]: { activeBridge: options.activeBridge } } }
          : settings,
      );
    }
    if (url.pathname.includes("/layers/")) return Response.json(options.layer ?? rich);
    if (url.pathname.includes("/nodes/")) return Response.json(node);
    return Response.json({
      ...detail,
      manifest: { ...detail.manifest, bridges: options.bridges ?? [] },
    });
  });
}

const summaries = () =>
  Array.from(
    document.querySelectorAll<HTMLDetailsElement>('details[name="learn-more"]'),
    (section) => section.querySelector("strong")?.textContent,
  );
const section = (id: string) => document.getElementById(id) as HTMLDetailsElement;

it("lists only the sections with content, in order, as one group", async () => {
  serve({ bridges });
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByRole("heading", { level: 2, name: "Learn more" })).toBeTruthy();
  expect(summaries()).toEqual([
    "Where this comes from",
    "Cheat sheet",
    "Compare with",
    "Think of it like…",
    "Problems in this lesson",
  ]);
  expect(section("sources").textContent).toContain("2 sources");
  expect(section("problems").textContent).toContain("1 problem");
  expect(document.querySelectorAll("details[open]")).toHaveLength(0);
});

it("leaves out sections without content", async () => {
  serve({ layer: { ...layer, body: { ...layer.body, cheatsheets: [] }, sources: [] } });
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByText("The opening beat")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Learn more" })).toBeNull();
  expect(document.querySelector('details[name="learn-more"]')).toBeNull();
});

it("numbers sources as the steps do, and wraps long links", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  const second = await screen.findByRole("button", { name: /^Source 2:/ });
  const first = screen.getAllByRole("button", { name: "Source 1: example.org/chapter" });
  expect(first).toHaveLength(2);
  expect(section("cheatsheet").contains(first[1] as Node)).toBe(true);
  const items = within(section("sources")).getAllByRole("listitem");
  expect(items.map((item) => item.getAttribute("data-source"))).toEqual(["reference", "second"]);
  expect(items[1]?.textContent?.startsWith("2")).toBe(true);
  const link = within(section("sources")).getByRole("link", { name: /very-long-path/ });
  expect(link.className).toContain("wrap-anywhere");
  fireEvent.click(second);
  fireEvent.click(await screen.findByRole("button", { name: "See all sources" }));
  await waitFor(() => expect(section("sources").open).toBe(true));
});

it("moves a step's analogy into Think of it like…", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  await screen.findByText("The closing beat");
  const closing = document.querySelector('[data-beat="closing"]') as HTMLElement;
  expect(closing.textContent).not.toContain("A post office");
  const analogies = section("analogies");
  expect(analogies.textContent).toContain("From step 2");
  expect(analogies.textContent).toContain("A post office");
});

it("lists the lesson's problems", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  await screen.findByText("The closing beat");
  expect(section("problems").textContent).toContain("beats[1] · This step has no source.");
});

it("opens the cheat sheet from a search link, once per navigation", async () => {
  serve();
  const { router } = renderShell(`${readerPath(rig.uuid, node.id)}?panel=cheatsheet`);
  await screen.findByText("The opening beat");
  await waitFor(() => expect(section("cheatsheet").open).toBe(true));
  expect(within(section("cheatsheet")).getByText("A reminder")).toBeTruthy();
  act(() => {
    section("cheatsheet").open = false;
  });
  await act(() => router.navigate(`${readerPath(rig.uuid, node.id)}#lesson-learn`));
  expect(section("cheatsheet").open).toBe(false);
});

it("opens the comparison for #bridge and changes it with Explain with", async () => {
  const fetcher = serve({ bridges });
  renderShell(`${readerPath(rig.uuid, node.id)}#bridge`);
  await screen.findByText("The opening beat");
  await waitFor(() => expect(section("bridge").open).toBe(true));
  expect(
    within(section("bridge")).getByText("Choose a comparison to see how these ideas connect."),
  ).toBeTruthy();
  fireEvent.keyDown(within(section("bridge")).getByRole("combobox", { name: "Explain with" }), {
    key: "ArrowDown",
  });
  fireEvent.click(await screen.findByRole("option", { name: "Compare with Kitchens" }));
  await waitFor(() =>
    expect(
      fetcher.mock.calls
        .filter(([, init]) => init.method === "PATCH")
        .map(([, init]) => JSON.parse(String(init.body))),
    ).toEqual([{ rigs: { [rig.uuid]: { activeBridge: "intro" } } }]),
  );
});

it("leaves out Compare with when the course has no comparisons", async () => {
  serve();
  renderShell(`${readerPath(rig.uuid, node.id)}#bridge`);
  await screen.findByText("The opening beat");
  expect(document.getElementById("bridge")).toBeNull();
  expect(screen.queryByRole("combobox", { name: "Explain with" })).toBeNull();
});
