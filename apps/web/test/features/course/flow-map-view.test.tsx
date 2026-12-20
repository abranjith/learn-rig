import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { App } from "../../../src/app.js";
import { FlowMapView } from "../../../src/features/course/flow-map-view.js";
import { detail, fakeApi, mastery, settings } from "../../support/fake-api.js";
import { required } from "./fixture.js";

function show(calm = false) {
  const track = required(detail.curriculum.tracks[0]);
  const topic = required(track.nodes[0]);
  const rig = {
    ...detail,
    curriculum: {
      ...detail.curriculum,
      tracks: [
        {
          ...track,
          nodes: [
            topic,
            { ...topic, title: "Previous", id: "prev" },
            { ...topic, id: "secret", title: "Secret" },
            { ...topic, id: "exam", role: "boss" as const, title: "Exam" },
          ],
        },
      ],
    },
    coverage: {
      ...detail.coverage,
      tracks: detail.coverage.tracks.map((t) => ({
        ...t,
        nodes: ["first-topic", "prev", "secret"].map((id) => ({ ...required(t.nodes[0]), id })),
      })),
    },
  };
  fakeApi(
    (url) =>
      Response.json(
        url.pathname.endsWith("mastery")
          ? { ...mastery, nodes: { prev: "studied" }, revealed: { secret: false } }
          : { ...settings, calmMode: calm },
      ),
    { progress: false },
  );
  render(<App router={createMemoryRouter([{ path: "/", element: <FlowMapView rig={rig} /> }])} />);
  return screen.findByRole("button", { name: "First topic, up next" });
}
it("selects, opens and returns to the map without leaking titles", async () => {
  const first = await show();
  expect(first.getAttribute("aria-current")).toBe("true");
  expect(screen.getByText("1 of 3 read")).toBeTruthy();
  fireEvent.keyDown(first, { key: "Enter" });
  const action = screen.getByText("Start lesson");
  expect(action.getAttribute("href")).toContain("/first-topic/0");
  expect(document.activeElement).toBe(action);
  expect(document.querySelectorAll(".bg-primary")).toHaveLength(1);
  fireEvent.keyDown(action, { key: "Escape" });
  expect(document.activeElement).toBe(first);
  fireEvent.click(screen.getByText("Previous"));
  expect(screen.getByText("Read again")).toBeTruthy();
  fireEvent.click(screen.getByText("Exam"));
  expect(screen.getByText("Open challenge").getAttribute("href")).toContain(
    "/challenges?boss=exam",
  );
  fireEvent.click(screen.getByText("Hidden topic"));
  expect(screen.getByText("Open anyway")).toBeTruthy();
  expect(document.body.textContent).not.toContain("Secret");
});
it("shows names without game elements", async () => {
  await show(true);
  expect(screen.getByText("Secret")).toBeTruthy();
  expect(screen.queryByText(/reveal hidden/)).toBeNull();
});
it("opens a sheet at narrow widths", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: (e: unknown[]) => void) {
        this.callback = callback;
      }
      callback: (e: unknown[]) => void;
      observe(el: HTMLElement) {
        if (el.classList.contains("flex-wrap")) this.callback([{ contentRect: { width: 375 } }]);
      }
      disconnect() {}
      unobserve() {}
    },
  );
  const first = await show();
  first.focus();
  fireEvent.keyDown(first, { key: "Enter" });
  expect(await screen.findByRole("dialog")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
