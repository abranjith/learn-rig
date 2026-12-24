import type { BuildSummary, Job } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { build, detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { jobFixture } from "../jobs/fixtures.js";

const progress = build.progress as NonNullable<BuildSummary["progress"]>;
const gap = {
  node: "first-topic",
  topic: "First topic",
  depth: "Start",
  reason: "checks" as const,
};
const newest = (item: BuildSummary, args: Job["args"] = {}) =>
  jobFixture({ id: item.id, op: "build", args, build: item, status: "succeeded" });

/** Opens the course page with this build; what it posts is answered from `posts`. */
function open(
  item: BuildSummary,
  {
    args = {},
    posts = {},
    course = detail,
  }: { args?: Job["args"]; posts?: Record<string, () => Response>; course?: unknown } = {},
) {
  const active = !["finished", "stopped"].includes(item.state) && !item.dismissed;
  const fetcher = fakeApi(
    (url, init) => {
      if (init.method === "POST")
        return posts[url.pathname]?.() ?? new Response(null, { status: 500 });
      return Response.json(url.pathname === "/api/settings" ? settings : course);
    },
    { builds: () => (active ? [item] : []), jobs: () => [newest(item, args)] },
  );
  renderShell(`/courses/${rig.uuid}`);
  return {
    sent: () =>
      fetcher.mock.calls
        .filter(([, init]) => init.method === "POST")
        .map(([url, init]) => [url.pathname, JSON.parse(String(init.body))]),
  };
}
const panel = async () => {
  const node = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('[data-pattern="build-status"]');
    if (!found) throw new Error("no panel yet");
    return found;
  });
  return { node, ...within(node) };
};
const buttons = (node: HTMLElement) =>
  [...within(node).queryAllByRole("button"), ...within(node).queryAllByRole("link")].map(
    (item) => item.textContent,
  );
const switches = (node: HTMLElement) =>
  within(node)
    .queryAllByRole("switch")
    .map((item) => item.getAttribute("id"))
    .map((id) => node.querySelector(`label[for="${id}"]`)?.textContent);
const PAUSE = "Pause after each part so I can review it";
const NOTIFY = "Tell me when it finishes, pauses or stops";

const FakeNotification = Object.assign(() => {}, {
  permission: "default" as NotificationPermission,
  requestPermission: vi.fn(
    async (): Promise<NotificationPermission> => FakeNotification.permission,
  ),
});
beforeEach(() => {
  FakeNotification.permission = "default";
  FakeNotification.requestPermission.mockClear();
  vi.stubGlobal("Notification", FakeNotification);
});
afterEach(() => localStorage.clear());

describe("the build panel", () => {
  it("shows a running build with its controls", async () => {
    open({
      ...build,
      progress: {
        ...progress,
        now: { action: "writing", topic: "First topic", depth: "Start", site: null, others: 2 },
        timeLeft: { unit: "hours", min: 4, max: 6 },
      },
    });
    const { node, getByText, getByRole } = await panel();
    expect(getByRole("status").textContent).toBe("Writing your courseRunning");
    expect(getByRole("progressbar", { name: "Part 2 of 9 · 83 of 214 lessons" })).toBeTruthy();
    expect(getByText("Writing First topic (Start) · 2 more in progress")).toBeTruthy();
    expect(getByText("About 4 to 6 hours until the lessons are written")).toBeTruthy();
    expect(buttons(node)).toEqual(["Stop building", "Open task"]);
    expect(getByRole("link", { name: "Open task" }).getAttribute("href")).toBe(
      `/activity/${build.id}`,
    );
    expect(switches(node)).toEqual([PAUSE, NOTIFY]);
  });

  it("has no time left before it is known, and says so between parts", async () => {
    open(build);
    const { node, getByText } = await panel();
    expect(getByText("Getting the next part ready")).toBeTruthy();
    expect(node.textContent).not.toContain("until the lessons are written");
  });

  it.each([
    [{ state: "waiting", reason: "course_busy" }, ["Stop building", "Open task"], [PAUSE, NOTIFY]],
    [{ state: "paused", reason: "review" }, ["Continue", "Hide this", "Open task"], [PAUSE]],
    [{ state: "stopped", reason: "cancelled" }, ["Continue", "Open task"], [PAUSE]],
  ] as const)("offers what fits %j", async (part, expectedButtons, expectedSwitches) => {
    open({ ...build, ...part });
    const { node } = await panel();
    expect(buttons(node)).toEqual(expectedButtons);
    expect(switches(node)).toEqual(expectedSwitches);
    expect(within(node).queryByTestId("now-line")).toBeNull();
  });

  it("offers to try gaps again once a build has finished", async () => {
    open({
      ...build,
      state: "finished",
      reason: "incomplete",
      progress: { ...progress, unwritten: [gap], unwrittenCount: 1 },
    });
    const { node, getByText, queryByRole } = await panel();
    expect(getByText("Your course is ready, with a few gaps")).toBeTruthy();
    expect(getByText("1 lesson couldn't be written")).toBeTruthy();
    expect(within(node).getByRole("listitem").textContent).toBe(
      "First topic (Start)It didn't pass the checks.",
    );
    expect(buttons(node)).toEqual(["Try these again", "Open task"]);
    expect(queryByRole("progressbar")).toBeNull();
    expect(switches(node)).toEqual([]);
  });

  it.each([
    [{ state: "finished", reason: "complete" }],
    [{ state: "stopped", progress: { ...progress, unfinished: false } }],
    [{ state: "paused", reason: "review", dismissed: true }],
  ] as const)("shows nothing for %j", async (part) => {
    open({ ...build, ...part });
    await screen.findByRole("heading", { level: 1, name: rig.title });
    await screen.findByText("Start lesson");
    expect(document.querySelector('[data-pattern="build-status"]')).toBeNull();
  });

  it("continues with the earlier options and the switch as it is now", async () => {
    const { sent } = open(
      { ...build, state: "paused", reason: "review", pauseAfterPart: true },
      {
        args: { approve: true, pauseAfterPart: true, maxTotalUsd: 20, flags: { gitInit: true } },
        posts: { "/api/jobs": () => Response.json(newest(build), { status: 202 }) },
      },
    );
    const { getByRole } = await panel();
    const pause = getByRole("switch", { name: PAUSE });
    expect(pause.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(pause);
    await waitFor(() => expect(pause.getAttribute("aria-checked")).toBe("false"));
    // The build has ended, so there is nothing to tell the server yet.
    expect(sent()).toEqual([]);
    fireEvent.click(getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(sent()).toEqual([
        [
          "/api/jobs",
          { op: "build", rig: rig.uuid, args: { pauseAfterPart: false, maxTotalUsd: 20 } },
        ],
      ]),
    );
  });

  it("switches the pause of a running build at once", async () => {
    const path = `/api/builds/${build.id}/pause-after-part`;
    const { sent } = open(build, {
      posts: { [path]: () => Response.json({ ...build, pauseAfterPart: true }) },
    });
    fireEvent.click((await panel()).getByRole("switch", { name: PAUSE }));
    await waitFor(() => expect(sent()).toEqual([[path, { enabled: true }]]));
  });

  it("asks before it stops a build", async () => {
    const path = `/api/jobs/${build.id}/cancel`;
    const { sent } = open(build, { posts: { [path]: () => Response.json(newest(build)) } });
    fireEvent.click((await panel()).getByRole("button", { name: "Stop building" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Stop building?" }));
    expect(dialog.getByText(/The lesson being written now is lost/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Keep building" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent()).toEqual([]);
    fireEvent.click((await panel()).getByRole("button", { name: "Stop building" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Stop building" }),
    );
    await waitFor(() => expect(sent()).toEqual([[path, {}]]));
  });

  it("says how to stop a build that runs in a terminal", async () => {
    open({ ...build, origin: "cli" });
    const { node, getByText } = await panel();
    expect(getByText("This build runs in a terminal. Press Ctrl+C there to stop it.")).toBeTruthy();
    expect(buttons(node)).toEqual(["Open task"]);
  });

  it("hides a paused build", async () => {
    const path = `/api/builds/${build.id}/dismiss`;
    const paused = { ...build, state: "paused", reason: "review" } as const;
    const { sent } = open(paused, {
      posts: { [path]: () => Response.json({ ...paused, dismissed: true }) },
    });
    fireEvent.click((await panel()).getByRole("button", { name: "Hide this" }));
    await waitFor(() => expect(sent()).toEqual([[path, {}]]));
  });

  it("says what went wrong", async () => {
    open(
      { ...build, state: "paused", reason: "review" },
      {
        posts: {
          "/api/jobs": () =>
            Response.json({ error: { code: "build_running", message: "x" } }, { status: 409 }),
        },
      },
    );
    fireEvent.click((await panel()).getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("This course is already being built.")).toBeTruthy();
  });

  it("has the page's one ink button, unless the outline is waiting for a review", async () => {
    const paused = { ...build, state: "paused", reason: "review" } as const;
    const ink = () =>
      [...document.querySelectorAll('main .bg-primary:not([role="switch"])')]
        .filter((item) => !item.closest('[role="switch"]'))
        .map((item) => item.textContent);
    open(paused);
    await panel();
    await screen.findByText("Start lesson");
    expect(ink()).toEqual(["Continue"]);
    document.body.replaceChildren();
    open(paused, { course: { ...detail, hasPendingChangeSet: true } });
    await panel();
    await screen.findByText("Review the outline");
    await screen.findByText("Start lesson");
    expect(ink()).toEqual(["Review the outline"]);
  });
});

describe("the notification switch", () => {
  const find = async () => (await panel()).getByRole("switch", { name: NOTIFY });

  it("asks the browser only when it is turned on, and remembers the choice", async () => {
    open(build);
    const toggle = await find();
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
    FakeNotification.permission = "granted";
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(localStorage.getItem("learn-rig.build-notifications")).toBe("on");
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    expect(localStorage.getItem("learn-rig.build-notifications")).toBeNull();
  });

  it("goes back and explains when the browser refuses", async () => {
    FakeNotification.permission = "denied";
    open(build);
    const toggle = await find();
    fireEvent.click(toggle);
    expect(await screen.findByText(/Your browser blocks notifications for this page/)).toBeTruthy();
    expect(FakeNotification.requestPermission).toHaveBeenCalledOnce();
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem("learn-rig.build-notifications")).toBeNull();
  });

  it("isn't there without the browser's API", async () => {
    vi.stubGlobal("Notification", undefined);
    open(build);
    expect(switches((await panel()).node)).toEqual([PAUSE]);
  });
});
