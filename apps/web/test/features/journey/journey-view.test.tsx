import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { detail, fakeApi, mastery, profile, rig, settings, today } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const course = {
  uuid: rig.uuid,
  title: rig.title,
  humanId: rig.id,
  nodes: 1,
  availability: "available",
  mastery: mastery.counts,
  collection: mastery.tierCounts,
  reviewItems: 0,
  challenges: { total: 2, won: 1 },
};
const score = { correct: 4, total: 5, at: 1 };
function show(rigs: (typeof course)[] = [], fail = false) {
  fakeApi(
    (url) => {
      if (url.pathname === "/api/profile")
        return Response.json({
          ...profile,
          summary: {
            ...profile.summary,
            xp: 42,
            streak: { ...profile.summary.streak, days: 1, todayDone: true },
          },
          rigs,
          recentBests: rigs.length
            ? [
                {
                  nodeId: "one",
                  nodeTitle: "One",
                  rigUuid: rig.uuid,
                  depth: 0,
                  best: score,
                  last: score,
                },
              ]
            : [],
        });
      if (url.pathname === "/api/today")
        return fail
          ? new Response(null, { status: 500 })
          : Response.json({
              ...today,
              quests: [1, 2, 3].map((n) => ({
                key: "read:" + n,
                kind: "read",
                target: n,
                progress: 0,
                done: false,
                xp: 15,
              })),
            });
      if (url.pathname === "/api/settings") return Response.json(settings);
      return Response.json(url.pathname.endsWith("mastery") ? mastery : detail);
    },
    { progress: false },
  );
  renderShell("/journey");
}
it("shows level progress, week, open goals and visit-only cheers", async () => {
  show();
  await screen.findByRole("heading", { name: "You're a Seed" });
  expect(screen.getByText("42 XP so far.")).toBeTruthy();
  expect(screen.getByText("58 XP more and your Seed becomes a Sprout.")).toBeTruthy();
  expect(screen.getByRole("img", { name: "Level 1: 42 of 100 XP" })).toBeTruthy();
  expect(screen.getByRole("listitem", { current: "step" }).textContent).toContain("Seed");
  const cheer = screen.getByRole("button", { name: "Cheer your Seed on" });
  fireEvent.click(cheer);
  fireEvent.click(cheer);
  expect(screen.getByText("2 cheers")).toBeTruthy();
  expect(screen.getByText("1 day")).toBeTruthy();
  expect(screen.getByText("0 of 2")).toBeTruthy();
  expect(await screen.findByRole("listitem", { current: "date" })).toBeTruthy();
  expect(document.querySelectorAll("[data-quest]")).toHaveLength(3);
  expect(document.querySelectorAll("main a.bg-primary")).toHaveLength(1);
  expect(screen.queryByText(/Challenges/)).toBeNull();
  expect(screen.getByText(/Answer a lesson/)).toBeTruthy();
});
it("links to challenges and a replay even if today fails", async () => {
  show([course], true);
  expect((await screen.findByRole("link", { name: /Challenges/ })).getAttribute("href")).toContain(
    "/challenges",
  );
  expect(screen.getByRole("link", { name: /Best: 4 of 5/ }).getAttribute("href")).toBe(
    "/courses/" + rig.uuid + "/topics/one/0/replay",
  );
  expect(screen.queryByText(/Today's goals/)).toBeNull();
});
it("lists each challenge course", async () => {
  show([course, { ...course, title: "Second", uuid: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" }]);
  expect(await screen.findAllByRole("link", { name: /1 of 2 won/ })).toHaveLength(2);
});
it("names the loading state", async () => {
  fakeApi(
    (url) =>
      url.pathname === "/api/profile" ? new Promise<Response>(() => {}) : Response.json(settings),
    { progress: false },
  );
  renderShell("/journey");
  expect(await screen.findByLabelText("Loading your journey")).toBeTruthy();
});
it("offers retry when the profile fails", async () => {
  fakeApi(
    (url) =>
      url.pathname === "/api/profile"
        ? new Response(null, { status: 500 })
        : Response.json(settings),
    { progress: false },
  );
  renderShell("/journey");
  expect(await screen.findByRole("alert")).toBeTruthy();
});
