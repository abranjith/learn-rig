import type { Settings, Today } from "@learn-rig/contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fakeApi, rig, settings, today } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const busy: Today = {
  ...today,
  summary: {
    ...today.summary,
    level: 4,
    xp: 630,
    streak: { ...today.summary.streak, days: 4, atRisk: false },
  },
  due: { total: 3, newFlashcards: 0, byRig: [] },
};

function serve({ calm = false, value = busy }: { calm?: boolean; value?: Today } = {}) {
  let current: Settings = { ...settings, calmMode: calm };
  return fakeApi(
    (url, init) => {
      if (url.pathname === "/api/settings") {
        if (init.method === "PATCH") current = { ...current, ...JSON.parse(String(init.body)) };
        return Response.json(current);
      }
      if (url.pathname === "/api/today") return Response.json(value);
      if (url.pathname === "/api/profile")
        return Response.json({ summary: value.summary, rigs: [], recentBests: [] });
      return Response.json({ rigs: [rig], unreadable: [] });
    },
    { progress: false },
  );
}

const header = () => screen.getByRole("banner");

describe("header", () => {
  it("preloads the search dialog when the page is idle, and cancels on unmount", async () => {
    const idle = vi.fn((_callback: IdleRequestCallback, _options?: IdleRequestOptions) => 7);
    const cancel = vi.fn();
    vi.stubGlobal("requestIdleCallback", idle);
    vi.stubGlobal("cancelIdleCallback", cancel);
    try {
      serve();
      const { unmount } = renderShell("/settings");
      await screen.findByRole("banner");
      expect(idle).toHaveBeenCalledOnce();
      expect(idle.mock.calls[0]?.[1]).toEqual({ timeout: 2000 });
      unmount();
      expect(cancel).toHaveBeenCalledWith(7);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("has exactly Home and Review in the main navigation, with the due count", async () => {
    serve();
    renderShell("/settings");
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    await within(nav).findByRole("link", { name: "Review, 3 due" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/", "/review"]);
    expect(within(nav).getByRole("link", { name: "Home" })).toBeTruthy();
  });

  it("names Review plainly when nothing is due", async () => {
    serve({ value: today });
    renderShell("/settings");
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    await waitFor(() => expect(within(nav).getByRole("link", { name: "Review" })).toBeTruthy());
  });

  it("opens search from the search field", async () => {
    serve();
    renderShell("/settings");
    await screen.findByRole("banner");
    await userEvent.click(
      within(header()).getByRole("button", { name: "Search lessons, topics and pages" }),
    );
    expect(await screen.findByRole("combobox", { name: "Search" })).toBeTruthy();
    expect(document.querySelector("dialog[open]")).not.toBeNull();
  });

  it("names the journey chip with the streak and shows no XP", async () => {
    serve();
    renderShell("/settings");
    await screen.findByRole("banner");
    const chip = await within(header()).findByRole("link", {
      name: "Your journey: Sapling, 4-day streak",
    });
    expect(chip.querySelector("[data-stage=sapling]")).toBeTruthy();
    expect(chip.getAttribute("href")).toBe("/journey");
    expect(within(header()).queryByText(/XP/)).toBeNull();
    expect(header().querySelector("[data-stage=sapling]")).not.toBeNull();
  });

  it("warns when the streak is at risk", async () => {
    serve({
      value: {
        ...busy,
        summary: { ...busy.summary, streak: { ...busy.summary.streak, atRisk: true } },
      },
    });
    renderShell("/settings");
    await screen.findByRole("banner");
    const chip = await within(header()).findByRole("link", {
      name: "Your journey: Sapling, 4-day streak. Read today to keep it",
    });
    expect(within(chip).getByText("4").className).toContain("text-hl-coral-ink");
  });

  it("is a plain Your journey link when game elements are off", async () => {
    serve({ calm: true });
    renderShell("/settings");
    await screen.findByRole("banner");
    await waitFor(() =>
      expect(within(header()).getByRole("link", { name: "Your journey" })).toBeTruthy(),
    );
    expect(within(header()).queryByText("4")).toBeNull();
    expect(header().querySelector("[data-stage=sapling]")).toBeNull();
  });

  it("lists Settings, Activity, What words mean and the themes, and switches theme", async () => {
    const fetcher = serve();
    renderShell("/");
    await screen.findByRole("banner");
    await userEvent.click(within(header()).getByRole("button", { name: "Settings and more" }));
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Settings", "Activity", "What words mean"]);
    expect(within(menu).getByRole("menuitem", { name: "Activity" }).getAttribute("href")).toBe(
      "/activity",
    );
    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((item) => item.textContent),
    ).toEqual(["Paper", "Graphite", "Match my computer"]);
    await userEvent.click(within(menu).getByRole("menuitemradio", { name: "Graphite" }));
    await waitFor(() =>
      expect(
        fetcher.mock.calls
          .filter(([url, init]) => url.pathname === "/api/settings" && init?.method === "PATCH")
          .map(([, init]) => JSON.parse(String(init?.body))),
      ).toEqual([{ theme: "dark" }]),
    );
  });

  it("opens What words mean on /settings#words", async () => {
    serve();
    renderShell("/settings#words");
    await screen.findByRole("banner");
    const summary = await screen.findByText("What words mean", { selector: "summary" });
    const details = summary.parentElement as HTMLDetailsElement;
    expect(details.id).toBe("words");
    await waitFor(() => expect(details.open).toBe(true));
  });

  it("keeps What words mean closed without the hash", async () => {
    serve();
    renderShell("/settings");
    await screen.findByRole("banner");
    const summary = await screen.findByText("What words mean", { selector: "summary" });
    expect((summary.parentElement as HTMLDetailsElement).open).toBe(false);
  });
});

it("keeps the header still on Journey", async () => {
  serve();
  renderShell("/journey");
  const chip = await screen.findByRole("link", { name: /Your journey: Sapling/ });
  expect(chip.querySelector("[data-motion=still]")).toBeTruthy();
});
it("shows a seed while waiting for today", async () => {
  fakeApi(
    (url) =>
      url.pathname === "/api/today" ? new Promise<Response>(() => {}) : Response.json(settings),
    { progress: false },
  );
  renderShell("/settings");
  const chip = await screen.findByRole("link", { name: "Your journey" });
  expect(chip.querySelector("[data-stage=seed]")).toBeTruthy();
  expect(chip.textContent).toBe("");
});
