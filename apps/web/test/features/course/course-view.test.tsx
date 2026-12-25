import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const url = `/courses/${rig.uuid}`;
function show(data: unknown = detail, search = "") {
  fakeApi((u) => Response.json(u.pathname === "/api/settings" ? settings : data));
  return renderShell(url + search);
}
it("shows learner progress, coach and the appendix without author controls", async () => {
  const { router } = show({
    ...detail,
    manifest: { ...detail.manifest, mentor: { name: "Ada", voice: "Kind" } },
    coverage: {
      ...detail.coverage,
      totals: {
        ...detail.coverage.totals,
        levels: { L0: { expected: 3, written: 2, reviewed: 1 } },
      },
    },
  });
  expect(await screen.findByText("Start lesson")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 1, name: rig.title })).toBeTruthy();
  for (const label of [
    "Understand the basics.",
    "Coach Ada",
    "How the agent was told to write as Coach Ada: Kind",
    "Depths in this course: Start, Explore",
    "Lessons list their sources where they have them.",
    "1 lesson checked by a person, 1 not checked yet.",
  ])
    expect(screen.getByText(label)).toBeTruthy();
  // The coach's instructions are for the agent, so they aren't part of the course header.
  expect(screen.getByText(/write as Coach Ada/).closest("details")).toBeTruthy();
  expect(screen.getByText(/of 1 topics read/)).toBeTruthy();
  expect(screen.queryByText(/challenges passed/)).toBeNull();
  expect(screen.getByText(rig.id).closest("details")).toBeTruthy();
  expect(screen.queryByText(/Problems|Reports|Recent tasks|Write and improve/)).toBeNull();
  expect(document.querySelectorAll("main .bg-primary")).toHaveLength(1);
  fireEvent.click(screen.getByText("List"));
  await waitFor(() => expect(router.state.location.search).toBe("?view=list"));
  expect(await screen.findByText("First topic")).toBeTruthy();
});
it("shows proposals as lists without a switch", async () => {
  show({
    ...detail,
    manifest: { ...detail.manifest, goal: undefined },
    curriculum: { ...detail.curriculum, status: "proposed" },
  });
  expect((await screen.findByText("Review the plan")).getAttribute("href")).toBe(`${url}/plan`);
  expect(screen.queryByText("Understand the basics.")).toBeNull();
  expect(screen.queryByText("Map")).toBeNull();
});
it("sends unavailable courses to tools", async () => {
  show({ ...detail, availability: "missing" });
  expect((await screen.findByText("See what's wrong")).getAttribute("href")).toBe(`${url}/tools`);
  expect(screen.getByText(/folder could not/)).toBeTruthy();
  expect(screen.queryByText("List")).toBeNull();
});
it.each([200, 422])("patches a comparison (%i)", async (status) => {
  const fetcher = fakeApi((u, init) =>
    u.pathname === "/api/settings"
      ? Response.json(settings, { status: init.method === "PATCH" ? status : 200 })
      : Response.json({
          ...detail,
          manifest: { ...detail.manifest, bridges: [{ id: "one", label: "One", familiar: "One" }] },
        }),
  );
  renderShell(url);
  fireEvent.click(await screen.findByText("Compare with One"));
  expect(
    await screen.findByText(status === 200 ? /Lessons now add notes/ : /comparison is no longer/),
  ).toBeTruthy();
  expect(fetcher.mock.calls.find(([, init]) => init.method === "PATCH")?.[1].body).toContain(
    '"activeBridge":"one"',
  );
});
it("redirects task bookmarks", async () => {
  const { router } = show(detail, "?job=abc");
  await waitFor(() => expect(router.state.location.pathname).toBe(`${url}/tools`));
  expect(router.state.location.search).toBe("?job=abc");
});

it("keeps longer comparison lists in a select", async () => {
  const bridges = ["one", "two", "three"].map((id) => ({ id, label: id, familiar: id }));
  show({ ...detail, manifest: { ...detail.manifest, bridges } });
  const select = await screen.findByRole("combobox", { name: "Explain with" });
  fireEvent.keyDown(select, { key: "ArrowDown" });
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual([
    "Plain words",
    "Compare with one",
    "Compare with two",
    "Compare with three",
  ]);
});
it("offers retry without suggesting a topic when mastery is unavailable", async () => {
  fakeApi(
    (u) =>
      u.pathname.endsWith("mastery")
        ? Response.json({}, { status: 500 })
        : Response.json(u.pathname.endsWith("settings") ? settings : detail),
    { progress: false },
  );
  renderShell(url);
  expect(await screen.findByRole("button", { name: "First topic, new" })).toBeTruthy();
  expect(screen.getByRole("alert")).toBeTruthy();
});
it("reserves the primary action for pending changes", async () => {
  show({ ...detail, hasPendingChangeSet: true });
  await screen.findByText("Start lesson");
  expect(screen.getByText("Review the plan").classList.contains("bg-primary")).toBe(true);
  expect(document.querySelectorAll("main .bg-primary")).toHaveLength(1);
});
