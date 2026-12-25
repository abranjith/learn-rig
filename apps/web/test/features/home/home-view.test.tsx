import type { Profile, RigSummary, Today } from "@learn-rig/contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SESSION_EXPIRED } from "../../../src/api/token.js";
import { walkthroughSrc } from "../../../src/features/home/how-it-works.js";
import {
  detail,
  fakeApi,
  mastery,
  profile,
  rig,
  settings,
  summary,
  today,
} from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const suggestion = {
  rigUuid: rig.uuid,
  rigTitle: rig.title,
  nodeId: "first-topic",
  nodeTitle: "First topic",
  level: "L0",
};
const quest = { key: "read:1", kind: "read" as const, target: 1, progress: 1, done: true, xp: 15 };
const busy: Today = {
  ...today,
  suggestions: [suggestion],
  due: { total: 4, newFlashcards: 0, byRig: [] },
  quests: [
    quest,
    { ...quest, key: "read:2", done: false, progress: 0 },
    { ...quest, key: "read:3", done: false, progress: 0 },
  ],
};
const reading: Profile = {
  recentBests: [],
  summary,
  rigs: [
    {
      uuid: rig.uuid,
      humanId: rig.id,
      title: rig.title,
      availability: "available",
      nodes: 4,
      mastery: { unseen: 3, studied: 1, checked: 0, retained: 0, applied: 0 },
      collection: { none: 0, bronze: 0, silver: 0, gold: 0, foil: 0 },
      reviewItems: 0,
      challenges: { total: 0, won: 0 },
    },
  ],
};

function serve({
  todayValue = busy,
  profileValue = reading,
  rigs = [{ ...rig, counts: { tracks: 1, nodes: 4, layers: 5 } }],
  unreadable = [] as { path: string; message: string }[],
  calm = false,
  status = 200,
  detailStatus = 200,
}: {
  todayValue?: Today;
  profileValue?: Profile;
  rigs?: RigSummary[];
  unreadable?: { path: string; message: string }[];
  calm?: boolean;
  status?: number;
  detailStatus?: number;
} = {}) {
  return fakeApi(
    (url) => {
      const path = url.pathname;
      if (path === "/api/settings") return Response.json({ ...settings, calmMode: calm });
      if (status !== 200)
        return Response.json({ error: { code: "internal", message: "x" } }, { status });
      if (path === "/api/today") return Response.json(todayValue);
      if (path === "/api/profile") return Response.json(profileValue);
      if (path === "/api/rigs") return Response.json({ rigs, unreadable });
      if (path.endsWith("/mastery")) return Response.json(mastery);
      if (detailStatus !== 200)
        return Response.json(
          { error: { code: "internal", message: "x" } },
          { status: detailStatus },
        );
      return Response.json(detail);
    },
    { progress: false },
  );
}

const main = () => screen.getByRole("main");

describe("Home", () => {
  it("shows Continue with the topic, chapter progress and a lesson link", async () => {
    serve();
    renderShell();
    const card = await screen.findByTestId("continue-card");
    expect(within(card).getByRole("heading", { level: 2, name: "First topic" })).toBeTruthy();
    expect(within(card).getByText("An introduction")).toBeTruthy();
    expect(within(card).getByText("First track: 0 of 1 read")).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Continue" }).getAttribute("href")).toBe(
      `/courses/${rig.uuid}/topics/first-topic/0`,
    );
    expect(
      within(card).getByRole("link", { name: "See the course map" }).getAttribute("href"),
    ).toBe(`/courses/${rig.uuid}`);
    expect(within(card).getByTestId("chapter-segments").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Pick up where you left off",
    );
  });

  it("has exactly one primary button", async () => {
    serve();
    renderShell();
    await screen.findByTestId("continue-card");
    await screen.findAllByTestId("rig-card");
    expect(main().querySelectorAll('[data-variant="primary"]')).toHaveLength(1);
  });

  it("shows the Review card with the count and a start link", async () => {
    serve();
    renderShell();
    const card = await screen.findByTestId("review-card");
    expect(within(card).getByText("4 cards to review")).toBeTruthy();
    const start = within(card).getByRole("link", { name: "Start review" });
    expect(start.getAttribute("href")).toBe("/review?start=1");
    expect(start.dataset.variant).toBe("outline");
  });

  it("makes Start review the ink button without a suggestion", async () => {
    serve({ todayValue: { ...busy, suggestions: [] } });
    renderShell();
    const card = await screen.findByTestId("review-card");
    expect(within(card).getByRole("link", { name: "Start review" }).dataset.variant).toBe(
      "primary",
    );
    // Cards are waiting, so nobody is up to date.
    expect(screen.queryByTestId("up-to-date")).toBeNull();
  });

  it("says the learner is up to date once, when nothing is due or suggested", async () => {
    serve({ todayValue: { ...busy, due: today.due, suggestions: [] } });
    renderShell();
    expect(await screen.findByTestId("up-to-date")).toBeTruthy();
    expect(screen.getByRole("link", { name: `Open ${rig.title}` }).getAttribute("href")).toBe(
      `/courses/${rig.uuid}`,
    );
    expect(screen.queryByTestId("review-card")).toBeNull();
    expect(screen.queryByText(/nothing to review/i)).toBeNull();
  });

  it("leaves Review out when nothing is due", async () => {
    serve({ todayValue: { ...busy, due: today.due } });
    renderShell();
    expect(await screen.findByTestId("continue-card")).toBeTruthy();
    expect(screen.queryByTestId("review-card")).toBeNull();
  });

  it("shows Today's goals with progress, and hides them in calm mode", async () => {
    serve();
    renderShell();
    const goals = await screen.findByTestId("goals-card");
    expect(within(goals).getByText("Today's goals")).toBeTruthy();
    expect(within(goals).getByText("1 of 3")).toBeTruthy();
  });

  it("hides goals with game elements off", async () => {
    serve({ calm: true });
    renderShell();
    await screen.findByTestId("continue-card");
    await waitFor(() => expect(screen.queryByTestId("goals-card")).toBeNull());
  });

  it("shows course progress and sorts courses by title", async () => {
    serve({
      rigs: [
        { ...rig, title: "Zebra course", counts: { tracks: 2, nodes: 4, layers: 4 } },
        { ...rig, uuid: "00000000-0000-4000-8000-000000000002", title: "Apple course" },
      ],
    });
    renderShell();
    const cards = await screen.findAllByTestId("rig-card");
    expect(cards.map((card) => within(card).getAllByRole("link")[0]?.textContent)).toEqual([
      "Apple course",
      "Zebra course",
    ]);
    expect(within(cards[1] as HTMLElement).getByText("1 of 4 topics read")).toBeTruthy();
    expect(within(cards[1] as HTMLElement).getByText("2 chapters")).toBeTruthy();
    expect(within(cards[0] as HTMLElement).getByText("Not started")).toBeTruthy();
  });

  it("shows one chip for an unavailable course and no progress", async () => {
    serve({
      rigs: (["invalid", "incompatible", "missing", "unregistered"] as const).map(
        (availability, i) => ({
          ...rig,
          uuid: `00000000-0000-4000-8000-00000000000${i + 1}`,
          title: `Course ${i}`,
          availability,
        }),
      ),
    });
    renderShell();
    const cards = await screen.findAllByTestId("rig-card");
    expect(cards.map((card) => within(card).getByText(/Needs|Folder|Removed/).textContent)).toEqual(
      ["Needs attention", "Needs an update", "Folder missing", "Removed"],
    );
    for (const card of cards) {
      expect(card.querySelectorAll("[data-slot=badge]")).toHaveLength(1);
      expect(card.querySelector("[data-slot=progress]")).toBeNull();
    }
  });

  it("shows a proposed plan as text and unreadable folders in details", async () => {
    serve({
      rigs: [{ ...rig, curriculumStatus: "proposed" }],
      unreadable: [{ path: "locked-folder", message: "Permission denied" }],
    });
    renderShell();
    expect((await screen.findByText("Plan ready for your review")).dataset.slot).not.toBe("badge");
    const summary = screen.getByText("Folders we couldn't read");
    expect(summary.tagName).toBe("SUMMARY");
    expect(screen.getByText("locked-folder")).toBeTruthy();
  });

  it("opens Add a course from ?add=course and clears the parameter", async () => {
    serve();
    const { router } = renderShell("/?add=course");
    expect(await screen.findByRole("dialog", { name: "Add a course" })).toBeTruthy();
    await waitFor(() => expect(router.state.location.search).toBe(""));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add a course" })).toBeNull());
  });

  it("shows the empty state with Add a course as the primary button", async () => {
    localStorage.setItem("learn-rig.how-it-works", "dismissed");
    serve({ rigs: [], todayValue: today, profileValue: profile });
    renderShell();
    expect(await screen.findByText("Add a course to get started.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a course" }).dataset.variant).toBe("primary");
    expect(screen.queryByTestId("up-to-date")).toBeNull();
    expect(screen.queryByTestId("goals-card")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toContain("left off");
    expect(screen.getByRole("link", { name: "See what the words mean" }).getAttribute("href")).toBe(
      "/words",
    );
  });

  it("turns Continue into up to date when the course detail fails", async () => {
    serve({ detailStatus: 500 });
    renderShell();
    expect(await screen.findByTestId("up-to-date", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByRole("link", { name: `Open ${rig.title}` })).toBeTruthy();
  });

  it("keeps Your courses when today fails", async () => {
    let failed = false;
    fakeApi(
      (url) => {
        if (url.pathname === "/api/settings") return Response.json(settings);
        if (url.pathname === "/api/today") {
          failed = true;
          return Response.json({ error: { code: "internal", message: "x" } }, { status: 500 });
        }
        if (url.pathname === "/api/profile") return Response.json(reading);
        return Response.json({ rigs: [rig], unreadable: [] });
      },
      { progress: false },
    );
    renderShell();
    expect(await screen.findAllByTestId("rig-card")).toHaveLength(1);
    await waitFor(() => expect(failed).toBe(true));
    expect(await screen.findByRole("button", { name: "Retry" }, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByTestId("continue-card")).toBeNull();
  });

  it("replaces the shell when the session expires", async () => {
    serve({ status: 401 });
    renderShell();
    expect(await screen.findByRole("heading", { name: SESSION_EXPIRED })).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("shows a not-found view", async () => {
    serve();
    renderShell("/unknown");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
  });
});

const fresh: Profile = {
  ...reading,
  rigs: reading.rigs.map((entry) => ({
    ...entry,
    mastery: { unseen: 4, studied: 0, checked: 0, retained: 0, applied: 0 },
  })),
};

describe("How it works on the first run", () => {
  it("shows three steps in place of Continue, with a welcome heading", async () => {
    serve({ profileValue: fresh });
    renderShell();
    const panel = await screen.findByTestId("how-it-works");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Welcome. Let's start learning.",
    );
    expect(within(panel).getByRole("heading", { level: 2, name: "How it works" })).toBeTruthy();
    const steps = within(panel).getAllByRole("listitem");
    expect(
      steps.map((step) => within(step).getByRole("heading", { level: 3 }).textContent),
    ).toEqual(["Pick a course", "Read, then check yourself", "Come back to review"]);
    expect(screen.queryByTestId("continue-card")).toBeNull();
    expect(screen.getByTestId("review-card")).toBeTruthy();
  });

  it("starts the suggested lesson as the page's one ink button", async () => {
    serve({ profileValue: fresh });
    renderShell();
    const panel = await screen.findByTestId("how-it-works");
    const start = within(panel).getByRole("link", { name: "Start your first lesson" });
    expect(start.getAttribute("href")).toBe(`/courses/${rig.uuid}/topics/first-topic/0`);
    expect(start.dataset.variant).toBe("primary");
    await screen.findAllByTestId("rig-card");
    expect(main().querySelectorAll('[data-variant="primary"]')).toHaveLength(1);
  });

  it("offers Add a course once without courses, and gives focus back after the dialog", async () => {
    serve({ rigs: [], todayValue: today, profileValue: profile });
    const { router } = renderShell();
    const panel = await screen.findByTestId("how-it-works");
    expect(within(panel).queryByRole("link", { name: "Start your first lesson" })).toBeNull();
    await screen.findByRole("region", { name: "Your courses" });
    expect(screen.queryByText("Add a course to get started.")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Your courses" })).toBeNull();
    expect(main().querySelectorAll('[data-variant="primary"]')).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Add a course" })).toBeNull();
    const add = within(panel).getByRole("link", { name: "Add a course" });
    await userEvent.click(add);
    expect(await screen.findByRole("dialog", { name: "Add a course" })).toBeTruthy();
    await waitFor(() => expect(router.state.location.search).toBe(""));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(add));
  });

  it("hides for good after Got it", async () => {
    serve({ profileValue: fresh });
    const { unmount } = renderShell();
    const panel = await screen.findByTestId("how-it-works");
    await userEvent.click(within(panel).getByRole("button", { name: "Got it" }));
    expect(await screen.findByTestId("continue-card")).toBeTruthy();
    expect(screen.queryByTestId("how-it-works")).toBeNull();
    expect(localStorage.getItem("learn-rig.how-it-works")).toBe("dismissed");
    unmount();
    renderShell();
    expect(await screen.findByTestId("continue-card")).toBeTruthy();
    expect(screen.queryByTestId("how-it-works")).toBeNull();
  });

  it("is not shown once the learner has read something", async () => {
    serve();
    renderShell();
    await screen.findByTestId("continue-card");
    expect(screen.queryByTestId("how-it-works")).toBeNull();
  });

  it("loads the sandboxed walkthrough only when opened, in the theme on screen", async () => {
    serve({ profileValue: fresh });
    renderShell();
    const panel = await screen.findByTestId("how-it-works");
    expect(panel.querySelector("iframe")).toBeNull();
    const summary = within(panel).getByText("Watch how it works");
    const details = summary.closest("details");
    if (!details) throw new Error("expected details");
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    const frame = await within(panel).findByTitle("How it works, step by step");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("src")).toBe("/visuals/how-it-works/light.html");
    expect(frame.getAttribute("loading")).toBe("lazy");
  });
});

describe("walkthroughSrc", () => {
  it("picks the dark file only for the dark theme", () => {
    expect(walkthroughSrc("dark")).toBe("/visuals/how-it-works/dark.html");
    expect(walkthroughSrc("light")).toBe("/visuals/how-it-works/light.html");
    expect(walkthroughSrc("anything")).toBe("/visuals/how-it-works/light.html");
  });
});
