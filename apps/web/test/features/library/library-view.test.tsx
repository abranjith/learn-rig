import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SESSION_EXPIRED } from "../../../src/api/token.js";
import { App } from "../../../src/app.js";
import { routes } from "../../../src/router.js";
import { settings } from "../../support/fake-api.js";

const uuid = "00000000-0000-4000-8000-000000000001";
beforeEach(() => sessionStorage.setItem("learn-rig.session-token", "test"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function openLibrary(body: unknown, status = 200, path = "/") {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) =>
      url.pathname === "/api/settings" ? Response.json(settings) : Response.json(body, { status }),
    ),
  );
  render(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />);
}

it("lists rigs by title with availability, counts and UUID links", async () => {
  const rigs = ["invalid", "unregistered", "missing", "available"].map((availability, index) => ({
    uuid: uuid.slice(0, -1) + (index + 1),
    id: `topic-${index}`,
    title: `Topic ${4 - index}`,
    path: null,
    availability,
    discoveredVia: null,
    curriculumStatus: index === 3 ? "approved" : null,
    hasPendingChangeSet: index === 0,
    contractVersion: null,
    indexedAt: null,
    counts: index === 3 ? { tracks: 1, nodes: 4, layers: 5 } : undefined,
  }));
  openLibrary({ rigs, unreadable: [{ path: "locked-folder", message: "Permission denied" }] });
  const cards = await screen.findAllByTestId("rig-card");
  expect(cards.map((card) => within(card).getByRole("link").textContent)).toEqual([
    "Topic 1",
    "Topic 2",
    "Topic 3",
    "Topic 4",
  ]);
  for (const [index, card] of cards.entries()) {
    const rig = rigs[3 - index];
    if (!rig) throw new Error("Unexpected library card");
    if (rig.availability === "available")
      expect(card.querySelector("[data-slot=badge]")).toBeNull();
    else expect(within(card).getByText(rig.availability).dataset.slot).toBe("badge");
    expect(card.querySelectorAll("[data-slot=badge]").length).toBeLessThanOrEqual(1);
    expect(within(card).getByRole("link").getAttribute("href")).toBe(`/rigs/${rig.uuid}`);
  }
  expect(screen.getByText("1 tracks · 4 nodes · 5 layers")).toBeTruthy();
  expect(screen.getByText("changes pending")).toBeTruthy();
  expect(screen.getByText("locked-folder")).toBeTruthy();
});

it("marks a proposal in yellow", async () => {
  openLibrary({
    rigs: [
      {
        uuid,
        id: "topic",
        title: "Topic",
        availability: "available",
        curriculumStatus: "proposed",
        hasPendingChangeSet: false,
        path: null,
        discoveredVia: null,
        contractVersion: null,
        indexedAt: null,
      },
    ],
    unreadable: [],
  });
  expect((await screen.findByText("proposed")).dataset.tone).toBe("yellow");
});
it("shows an empty library", async () => {
  openLibrary({ rigs: [], unreadable: [] });
  expect(await screen.findByRole("heading", { name: "No rigs yet" })).toBeTruthy();
});

it("replaces the shell when the session expires", async () => {
  openLibrary({}, 401);
  expect(await screen.findByRole("heading", { name: SESSION_EXPIRED })).toBeTruthy();
  expect(screen.queryByRole("navigation")).toBeNull();
});

it("shows a not-found view", async () => {
  openLibrary({}, 200, "/unknown");
  expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
});
