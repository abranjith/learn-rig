import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

function serve(options: { lessonMode?: "scroll" | "step"; topic?: object; pages?: object } = {}) {
  return fakeApi((url) => {
    if (url.pathname === "/api/settings")
      return Response.json({ ...settings, lessonMode: options.lessonMode ?? "scroll" });
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    if (url.pathname.includes("/nodes/")) return Response.json({ ...node, ...options.topic });
    return Response.json({ ...detail, ...options.pages });
  });
}

it("shows the breadcrumb, stepper, title and depth switcher above the lesson", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByText("What happens next?")).toBeTruthy();
  const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
  expect(crumbs.getByRole("link", { name: "First track" }).getAttribute("href")).toBe(
    `/courses/${rig.uuid}`,
  );
  const stepper = screen.getByRole("navigation", { name: "Lesson progress" });
  const stages = within(stepper).getAllByRole("link");
  expect(stages.map((stage) => stage.textContent)).toEqual([
    "Quick guess",
    "Learn · 2 steps",
    "Next topic",
  ]);
  expect(stages[0]?.getAttribute("aria-current")).toBe("step");
  expect(screen.getByRole("heading", { level: 1, name: "First topic" })).toBeTruthy();
  const depth = within(screen.getByRole("navigation", { name: "Depth" }));
  expect(depth.getByRole("link", { name: "Start" }).getAttribute("aria-current")).toBe("page");
  expect(
    depth
      .getByText(/Explore/)
      .closest("[data-state]")
      ?.getAttribute("data-state"),
  ).toBe("unwritten");
  expect(depth.getByText(/Not written yet/)).toBeTruthy();
  const order = [stepper, screen.getByRole("heading", { level: 1 }), depth.getByText("Start")];
  for (const [index, element] of order.slice(1).entries())
    expect(
      (order[index] as Element).compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/\bL\d\b/);
});

it("shows every step at once in scroll mode, with source and report icons", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByText("The opening beat")).toBeTruthy();
  expect(screen.getByText("The closing beat")).toBeTruthy();
  expect(screen.queryByRole("radio", { name: "Scroll" })).toBeNull();
  expect(screen.queryByRole("group", { name: "Reading mode" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  const opening = document.querySelector('[data-beat="opening"]') as HTMLElement;
  const closing = document.querySelector('[data-beat="closing"]') as HTMLElement;
  expect(
    within(opening).getByRole("button", { name: "Source 1: example.org/chapter" }),
  ).toBeTruthy();
  expect(within(closing).queryByRole("button", { name: /^Source/ })).toBeNull();
  expect(
    within(closing).getByRole("button", { name: "Report a problem with step 2" }),
  ).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/\[1\]|unsourced/);
});

it("shows one step at a time in step mode", async () => {
  serve({ lessonMode: "step" });
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByText("The opening beat")).toBeTruthy();
  expect(screen.queryByText("The closing beat")).toBeNull();
  expect(screen.queryByRole("radio", { name: "Scroll" })).toBeNull();
  expect(screen.getByRole("link", { name: "Learn · step 1 of 2" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("The closing beat")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Learn · step 2 of 2" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
});

it("reveals the quick guess answer", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByText("What happens next?")).toBeTruthy();
  expect(screen.queryByText("The answer")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show the answer" }));
  expect(await screen.findByText("The answer")).toBeTruthy();
});

it("shows only the requested depth", async () => {
  serve({ topic: { layers: [...node.layers, { ...node.layers[0], level: 1, levelId: "L1" }] } });
  renderShell(readerPath(rig.uuid, node.id, "L1"));
  expect(await screen.findByText("The opening beat")).toBeTruthy();
  expect(screen.getAllByText("The opening beat")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Explore" }).getAttribute("aria-current")).toBe("page");
  expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
});

it("shows a challenge topic's summary without a stepper or depth switcher", async () => {
  serve({
    topic: {
      role: "boss",
      layers: [],
      prerequisites: ["first-topic"],
      practice: { follow_up: 0, flashcard: 0, scenario: 2 },
    },
  });
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByRole("heading", { level: 2, name: "Builds on" })).toBeTruthy();
  expect(screen.getByText(/2 challenges/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Open challenges" })).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: "Lesson progress" })).toBeNull();
  expect(screen.queryByRole("navigation", { name: "Depth" })).toBeNull();
});

it("links to written depths when the requested depth is missing", async () => {
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname.endsWith("/layers/L0")) return Response.json(layer);
    if (url.pathname.endsWith("/layers/L1"))
      return Response.json(
        {
          error: {
            code: "layer_missing",
            message: "Missing",
            issues: [{ path: "L0", message: "Available" }],
          },
        },
        { status: 404 },
      );
    return Response.json(url.pathname.includes("/nodes/") ? { ...node, retired: true } : detail);
  });
  renderShell(readerPath(rig.uuid, node.id, "L1"));
  expect(await screen.findByText("Explore isn't written yet.")).toBeTruthy();
  expect(screen.getByText("Removed from the course")).toBeTruthy();
  await waitFor(() =>
    expect(
      screen.getAllByRole("link", { name: "Start" }).map((link) => link.getAttribute("href")),
    ).toContain(readerPath(rig.uuid, node.id, "L0")),
  );
});
