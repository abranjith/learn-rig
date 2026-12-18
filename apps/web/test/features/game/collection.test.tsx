import { screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  detail,
  fakeApi,
  mastery,
  progressDefaults,
  rig,
  settings,
} from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const key = `learn-rig:collection-seen:${rig.uuid}`;
function show(revealed: boolean, calm = false) {
  fakeApi(
    (url, init) => {
      if (url.pathname.endsWith("/mastery"))
        return Response.json({
          ...mastery,
          tiers: { "first-topic": "silver" },
          revealed: { "first-topic": revealed },
        });
      if (url.pathname === "/api/settings") return Response.json({ ...settings, calmMode: calm });
      return progressDefaults(url, init) ?? Response.json(detail);
    },
    { progress: false },
  );
  renderShell(`/rigs/${rig.uuid}/collection`);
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
  expect((await screen.findAllByText("Not yet discovered")).length).toBeGreaterThan(0);
  expect(screen.queryByText("First topic")).toBeNull();
});
it("keeps the calm route accessible", async () => {
  show(true, true);
  expect(await screen.findByText(/Turn calm mode off/)).toBeTruthy();
  expect(document.querySelector('[data-pattern="codex-card"]')).toBeNull();
});
