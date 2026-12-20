import type { Profile } from "@learn-rig/contract";
import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  detail,
  fakeApi,
  progressDefaults,
  rig,
  settings,
  summary,
} from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const profile: Profile = {
  summary: {
    ...summary,
    xp: 150,
    level: 2,
    levelStartXp: 100,
    nextLevelXp: 300,
    streak: {
      freezes: { held: 0, max: 2 },
      covered: [],
      days: 1,
      best: 4,
      todayDone: true,
      atRisk: false,
    },
  },
  rigs: [
    {
      uuid: rig.uuid,
      humanId: rig.id,
      title: rig.title,
      availability: "available",
      nodes: 2,
      mastery: { unseen: 1, studied: 0, checked: 1, retained: 0, applied: 0 },
      reviewItems: 3,
      collection: { none: 1, bronze: 0, silver: 1, gold: 0, foil: 0 },
    },
  ],
};

function serve(calm = false) {
  fakeApi(
    (url, init) => {
      if (url.pathname === "/api/settings") return Response.json({ ...settings, calmMode: calm });
      if (url.pathname === "/api/profile") return Response.json(profile);
      return progressDefaults(url, init) ?? Response.json(detail);
    },
    { progress: false },
  );
}

it("shows the level progress, streaks and one row per rig", async () => {
  serve();
  renderShell("/journey");
  expect(await screen.findByText("Level 2")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Your journey" })).toBeTruthy();
  const bar = screen.getByRole("progressbar", { name: "Level 2 progress" });
  expect(bar.getAttribute("aria-valuenow")).toBe("50");
  expect(bar.getAttribute("aria-valuemax")).toBe("200");
  expect(screen.getByText("150 XP to level 3")).toBeTruthy();
  expect(screen.getByText("Best streak: 4 days")).toBeTruthy();
  expect(screen.getByRole("link", { name: rig.title }).getAttribute("href")).toBe(
    `/courses/${rig.uuid}`,
  );
  const row = screen.getByRole("list", { name: `${rig.title} mastery` });
  expect(within(row).getByText("Answered").parentElement?.textContent).toBe("Answered1");
  expect(screen.getByText("3 review items · 2 topics")).toBeTruthy();
});

it("shows plain numbers in calm mode", async () => {
  serve(true);
  renderShell("/journey");
  expect(await screen.findByText("Level 2")).toBeTruthy();
  await waitFor(() => expect(screen.getByText("Best streak")).toBeTruthy());
  expect(document.querySelector("[data-pattern='xp-counter']")).toBeNull();
  expect(screen.getByText("150")).toBeTruthy();
});
