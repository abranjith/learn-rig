import type { SearchResult, Settings } from "@learn-rig/contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { fakeApi, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const hit: SearchResult[number] = {
  rigUuid: rig.uuid,
  rigId: rig.id,
  nodeId: node.id,
  docType: "node",
  level: null,
  bridgeId: null,
  title: "Review intervals",
  snippet: { text: "How review works", highlights: [[4, 10]] },
};

function api(results: SearchResult = [hit], status = 200) {
  let current: Settings = settings;
  return fakeApi(async (url, init) => {
    if (url.pathname === "/api/settings") {
      if (init.method === "PATCH") current = { ...current, ...JSON.parse(String(init.body)) };
      return Response.json(current);
    }
    if (url.pathname === "/api/search")
      return status === 200
        ? Response.json(results)
        : Response.json({ error: { code: "internal", message: "x" } }, { status });
    return Response.json({ rigs: [rig], unreadable: [] });
  });
}

const groupNames = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

describe("search page", () => {
  it("renders the groups with the Review page first and sets the title", async () => {
    api();
    renderShell("/search?q=review");
    expect(
      await screen.findByRole("heading", { level: 1, name: 'Results for "review"' }),
    ).toBeTruthy();
    await screen.findByRole("link", { name: /Review intervals/ });
    expect(groupNames()).toEqual(["Pages and actions", "What words mean", "Lessons"]);
    const pages = screen.getByRole("region", { name: "Pages and actions" });
    const [first] = within(pages).getAllByRole("listitem");
    expect(
      within(first as HTMLElement)
        .getByRole("link")
        .getAttribute("href"),
    ).toBe("/review");
    expect(document.title).toBe('Results for "review"');
  });

  it("shows only words for type=words, with the definition in place", async () => {
    const fetcher = api();
    renderShell("/search?q=chapter&type=words");
    await screen.findByRole("heading", { level: 2, name: "What words mean" });
    expect(groupNames()).toEqual(["What words mean"]);
    const summary = screen
      .getByText("Chapter", { selector: "mark" })
      .closest("summary") as HTMLElement;
    await userEvent.click(summary);
    expect((summary.parentElement as HTMLDetailsElement).open).toBe(true);
    expect(within(summary.parentElement as HTMLElement).getByText("track").tagName).toBe("CODE");
    expect(fetcher.mock.calls.some(([url]) => url.pathname === "/api/search")).toBe(false);
  });

  it("reads a bad type as all", async () => {
    api();
    renderShell("/search?q=review&type=bogus");
    await screen.findByRole("link", { name: /Review intervals/ });
    expect(groupNames()).toContain("Pages and actions");
    expect((screen.getByRole("radio", { name: "All" }) as HTMLInputElement).checked).toBe(true);
  });

  it("replaces the URL on submit and when a chip changes", async () => {
    api();
    const { router } = renderShell("/search?q=review");
    const input = await screen.findByRole("searchbox", { name: "Search" });
    await userEvent.clear(input);
    await userEvent.type(input, "dark{Enter}");
    await waitFor(() => expect(router.state.location.search).toBe("?q=dark"));
    expect(router.state.historyAction).toBe("REPLACE");
    await userEvent.click(screen.getByRole("radio", { name: "Pages and actions" }));
    await waitFor(() => expect(router.state.location.search).toBe("?q=dark&type=pages"));
    expect(groupNames()).toEqual(["Pages and actions"]);
  });

  it("runs an action from its button", async () => {
    const fetcher = api();
    renderShell("/search?q=graphite&type=pages");
    await userEvent.click(await screen.findByRole("button", { name: /Switch to Graphite/ }));
    await waitFor(() =>
      expect(
        fetcher.mock.calls.some(
          ([url, init]) => url.pathname === "/api/settings" && init?.method === "PATCH",
        ),
      ).toBe(true),
    );
  });

  it("shows the empty state for short queries and no results otherwise", async () => {
    api([]);
    const { router } = renderShell("/search?q=r");
    expect(
      await screen.findByText("Search lessons, courses, settings and what words mean."),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Depth" }));
    await waitFor(() => expect(router.state.location.search).toBe("?q=Depth"));
    await router.navigate("/search?q=qqzzx");
    expect(await screen.findByText('Nothing matches "qqzzx".')).toBeTruthy();
  });

  it("shows the API error with client results", async () => {
    api([], 500);
    renderShell("/search?q=review");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Start review/ })).toBeTruthy();
  });
});
