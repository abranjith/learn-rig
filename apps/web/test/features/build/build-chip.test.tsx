import type { BuildSummary, Settings } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { build, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

function open(builds: () => readonly BuildSummary[] | number, current: Settings = settings) {
  const fetcher = fakeApi(
    (url, init) =>
      Response.json(
        init.method === "POST"
          ? { ...build, state: "paused", reason: "review", dismissed: true }
          : url.pathname === "/api/settings"
            ? current
            : { rigs: [rig], unreadable: [] },
      ),
    { builds },
  );
  renderShell("/settings");
  return fetcher;
}
const chip = () => document.querySelector<HTMLElement>('[data-pattern="build-indicator"]');

it.each([
  [{ state: "running" }, "Building Sample topics: 83 of 214 lessons", "83 of 214"],
  [{ state: "running", progress: null }, "Building Sample topics: 0 of 0 lessons", "0 of 0"],
  [{ state: "waiting" }, "Sample topics is waiting to continue", "Waiting"],
  [{ state: "paused", reason: "review" }, "Sample topics is paused", "Paused"],
] as const)("names a build that is %j and links to its course", async (part, name, text) => {
  open(() => [{ ...build, ...part }]);
  const banner = within(await screen.findByRole("banner"));
  const link = await banner.findByRole("link", { name });
  expect(link.textContent).toBe(text);
  expect(link.getAttribute("href")).toBe(`/courses/${rig.uuid}`);
  expect(!!banner.queryByRole("button", { name: /^Hide/ })).toBe(part.state === "paused");
});

it("counts several builds, links to Activity, and hides none of them", async () => {
  open(() => [build, { ...build, id: "01ARZ3NDEKTSV4RRFFQ69G5FB1", state: "paused" }]);
  const link = await screen.findByRole("link", { name: "2 builds. Open Activity." });
  expect(link.getAttribute("href")).toBe("/activity");
  expect(screen.queryByRole("button", { name: /^Hide/ })).toBeNull();
});

it("goes away once a paused build is hidden", async () => {
  let builds: BuildSummary[] = [{ ...build, state: "paused", reason: "review" }];
  const fetcher = open(() => builds);
  const hide = await screen.findByRole("button", {
    name: "Hide the paused build of Sample topics",
  });
  builds = [];
  fireEvent.click(hide);
  await waitFor(() => expect(chip()).toBeNull());
  expect(
    fetcher.mock.calls.some(([url]) => url.pathname === `/api/builds/${build.id}/dismiss`),
  ).toBe(true);
});

it.each([[[]], [404]])("shows nothing when the answer is %j", async (answer) => {
  const fetcher = open(() => answer);
  await waitFor(() =>
    expect(fetcher.mock.calls.some(([url]) => url.pathname === "/api/builds/active")).toBe(true),
  );
  await screen.findByTestId("journey-chip");
  expect(chip()).toBeNull();
});

it.each([true, false])("stands before the journey chip in calm mode %s", async (calmMode) => {
  open(() => [build], { ...settings, calmMode });
  await waitFor(() => expect(chip()).not.toBeNull());
  const journey = await screen.findByTestId("journey-chip");
  expect(chip()?.compareDocumentPosition(journey)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});
