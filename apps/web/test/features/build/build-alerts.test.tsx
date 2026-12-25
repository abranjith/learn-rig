import type { BuildSummary } from "@learn-rig/contract";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { build, detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { jobFixture } from "../jobs/fixtures.js";

class FakeNotification {
  static permission: NotificationPermission = "granted";
  static requestPermission = vi.fn();
  static shown: FakeNotification[] = [];
  onclick: (() => void) | null = null;
  close = vi.fn();
  constructor(
    readonly title: string,
    readonly options: NotificationOptions,
  ) {
    FakeNotification.shown.push(this);
  }
}
let active: BuildSummary[];
let ended: BuildSummary;
let visibility: DocumentVisibilityState;
let course: unknown;
beforeEach(() => {
  active = [build];
  ended = { ...build, state: "finished", reason: "complete" };
  course = detail;
  visibility = "visible";
  FakeNotification.shown = [];
  FakeNotification.permission = "granted";
  vi.stubGlobal("Notification", FakeNotification);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
});
afterEach(() => localStorage.clear());

const show = (next: DocumentVisibilityState) =>
  act(async () => {
    visibility = next;
    document.dispatchEvent(new Event("visibilitychange"));
  });
async function open(path = "/settings") {
  const fetcher = fakeApi(
    (url) => {
      if (url.pathname === "/api/settings") return Response.json(settings);
      if (url.pathname === "/api/rigs") return Response.json({ rigs: [rig], unreadable: [] });
      if (url.pathname === `/api/jobs/${build.id}`)
        return Response.json(jobFixture({ id: build.id, op: "build", build: ended }));
      return Response.json(course);
    },
    { builds: () => active },
  );
  const { router } = renderShell(path);
  const asked = (name: string) =>
    fetcher.mock.calls.filter(([url]) => url.pathname === name).length;
  await waitFor(() => expect(asked("/api/builds/active")).toBeGreaterThan(0));
  await screen.findByRole("banner");
  return {
    router,
    asked,
    /** The next answer to the question for builds. */
    async next(builds: BuildSummary[]) {
      const before = asked("/api/builds/active");
      active = builds;
      // The browser asks again when its window gets focus.
      await act(async () => {
        window.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => expect(asked("/api/builds/active")).toBeGreaterThan(before), {
        timeout: 4500,
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    },
  };
}
const toast = (text: string) => waitFor(() => expect(document.body.textContent).toContain(text));

describe("BuildAlerts", () => {
  it.each([
    [{ state: "finished", reason: "complete" }, "Sample topics is ready to study."],
    [{ state: "paused", reason: "review" }, "Sample topics: a stage is ready for you to read."],
    [
      { state: "paused", reason: "usage_limit" },
      "Sample topics is paused because your agent reached its usage limit.",
    ],
    [{ state: "stopped", reason: "cancelled" }, "Sample topics stopped building."],
  ] as const)("tells a visible page about %j, once", async (part, text) => {
    const { next, asked, router } = await open();
    await screen.findByRole("link", { name: /^Building/ });
    ended = { ...build, ...part };
    await next(part.state === "paused" ? [ended] : []);
    await toast(text);
    expect(asked(`/api/jobs/${build.id}`)).toBe(1);
    expect(FakeNotification.shown).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Open course" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/courses/${rig.uuid}`));
  });

  it("names the gaps of a finished build", async () => {
    const { next } = await open();
    await screen.findByRole("link", { name: /^Building/ });
    ended = {
      ...build,
      state: "finished",
      reason: "incomplete",
      progress: build.progress && { ...build.progress, unwrittenCount: 2 },
    };
    await next([]);
    await toast("Sample topics is ready. 2 lessons couldn't be written.");
  });

  it("says nothing about what was so when the page opened", async () => {
    active = [{ ...build, state: "paused", reason: "review" }];
    const { next, asked } = await open();
    await screen.findByRole("link", { name: "Sample topics is paused" });
    await next([]);
    expect(asked(`/api/jobs/${build.id}`)).toBe(0);
  });

  it("notifies a hidden page, and opens the course from there", async () => {
    localStorage.setItem("learn-rig.build-notifications", "on");
    const focus = vi.spyOn(window, "focus").mockImplementation(() => {});
    const { next, router } = await open();
    await screen.findByRole("link", { name: /^Building/ });
    visibility = "hidden";
    await next([]);
    await waitFor(() => expect(FakeNotification.shown).toHaveLength(1));
    const [notification] = FakeNotification.shown;
    expect(notification).toMatchObject({
      title: "Learn",
      options: { body: "Sample topics is ready to study.", tag: `${build.id}-finished` },
    });
    act(() => notification?.onclick?.());
    expect(focus).toHaveBeenCalled();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/courses/${rig.uuid}`));
    await show("visible");
    expect(screen.queryByRole("button", { name: "Open course" })).toBeNull();
  });

  it.each([
    ["the learner hasn't asked for it", undefined, "granted"],
    ["the browser no longer allows it", "on", "denied"],
  ] as const)("keeps the message for later when %s", async (_why, stored, permission) => {
    if (stored) localStorage.setItem("learn-rig.build-notifications", stored);
    FakeNotification.permission = permission;
    const { next } = await open();
    await screen.findByRole("link", { name: /^Building/ });
    visibility = "hidden";
    await next([]);
    expect(FakeNotification.shown).toEqual([]);
    expect(document.body.textContent).not.toContain("is ready to study");
    await show("visible");
    await toast("Sample topics is ready to study.");
  });

  it("refetches a course when the server has reloaded it", async () => {
    course = {
      ...detail,
      coverage: {
        ...detail.coverage,
        tracks: detail.coverage.tracks.map((track) => ({
          ...track,
          nodes: track.nodes.map((topic) => ({ ...topic, levels: { L0: "none", L1: "none" } })),
        })),
      },
    };
    const { next, asked } = await open(`/courses/${rig.uuid}?view=list`);
    const lesson = () => screen.queryByRole("link", { name: /^First topic/ });
    await screen.findByText("First topic");
    expect(lesson()).toBeNull();
    const path = `/api/rigs/${rig.uuid}`;
    const before = asked(path);
    await next([build]);
    expect(asked(path)).toBe(before);
    // A lesson has been written since.
    course = detail;
    await next([{ ...build, contentAt: 2 }]);
    await waitFor(() => expect(lesson()).not.toBeNull());
  });
});
