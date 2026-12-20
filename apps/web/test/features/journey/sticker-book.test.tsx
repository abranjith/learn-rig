import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  detail,
  fakeApi,
  mastery,
  profile,
  progressDefaults,
  rig,
  settings,
} from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const key = `learn-rig:collection-seen:${rig.uuid}`;
function show(revealed: boolean, calm = false, count = 1, boss = false) {
  fakeApi(
    (url, init) => {
      if (url.pathname === "/api/profile")
        return Response.json({
          ...profile,
          rigs: Array.from({ length: count }, (_, i) => ({
            uuid: i ? "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa" + i : rig.uuid,
            title: i ? "Course " + i : rig.title,
            humanId: rig.id,
            nodes: 1,
            availability: "available",
            mastery: mastery.counts,
            collection: mastery.tierCounts,
            reviewItems: 0,
            challenges: { total: 0, won: 0 },
          })),
        });
      if (url.pathname.endsWith("/mastery"))
        return Response.json({
          ...mastery,
          tiers: { "first-topic": "silver" },
          revealed: { "first-topic": revealed },
        });
      if (url.pathname === "/api/settings") return Response.json({ ...settings, calmMode: calm });
      const course = structuredClone(detail);
      if (boss)
        for (const chapter of course.curriculum.tracks)
          for (const topic of chapter.nodes)
            if (topic.id === "first-topic") Object.assign(topic, { role: "boss" });
      return progressDefaults(url, init) ?? Response.json(course);
    },
    { progress: false },
  );
  return renderShell(count === 1 ? `/courses/${rig.uuid}/stickers` : "/journey?course=unknown");
}
it.each([null, "broken", '{"first-topic":"bronze"}', '{"first-topic":"gold"}'])(
  "compares tiers with %s",
  async (previous) => {
    localStorage.removeItem(key);
    if (previous) localStorage.setItem(key, previous);
    show(true);
    expect(await screen.findByText("First track")).toBeTruthy();
    expect(Boolean(screen.queryByText("New tier"))).toBe(previous?.includes("bronze") ?? false);
    await waitFor(() => expect(localStorage.getItem(key)).toContain("silver"));
  },
);
it("obscures titles", async () => {
  show(false);
  expect((await screen.findAllByText("Hidden topic")).length).toBeGreaterThan(0);
  expect(screen.queryByText("First topic")).toBeNull();
});
it("keeps the calm route accessible", async () => {
  show(true, true);
  expect(await screen.findByText("Streak savers")).toBeTruthy();
  expect(document.querySelector('[data-pattern="codex-card"]')).toBeNull();
});

it("falls back and switches courses with replace", async () => {
  const { router } = show(true, false, 2);
  expect(await screen.findByText("Sticker book · " + rig.title)).toBeTruthy();
  fireEvent.click(await screen.findByText("Course 1"));
  await waitFor(() =>
    expect(router.state.location.search).toBe("?course=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1"),
  );
  expect(router.state.historyAction).toBe("REPLACE");
});
it("uses a select for five courses", async () => {
  show(true, false, 5);
  expect(await screen.findByRole("combobox", { name: "Course" })).toBeTruthy();
});
it("opens the lesson from its card", async () => {
  const { router } = show(true);
  fireEvent.click(await screen.findByRole("button", { name: /First topic/ }));
  await waitFor(() => expect(router.state.location.pathname).toContain("/topics/first-topic"));
});

it("opens a challenge and hides the switcher for a single course", async () => {
  const { router } = show(true, false, 1, true);
  const button = await screen.findByRole("button", { name: /First topic/ });
  expect(screen.queryByRole("radiogroup", { name: "Course" })).toBeNull();
  fireEvent.click(button);
  await waitFor(() => expect(router.state.location.pathname).toContain("/challenges"));
});
