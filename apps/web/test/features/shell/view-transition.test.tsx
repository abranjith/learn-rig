import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, layer, node, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

type Start = (update: () => unknown) => {
  finished: Promise<void>;
  ready: Promise<void>;
  updateCallbackDone: Promise<void>;
  skipTransition: () => void;
};
let start: ReturnType<typeof vi.fn<Start>>;

beforeEach(() => {
  start = vi.fn<Start>((update) => {
    const done = Promise.resolve(update()).then(() => undefined);
    return { finished: done, ready: done, updateCallbackDone: done, skipTransition: () => {} };
  });
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
});
afterEach(() => {
  Reflect.deleteProperty(document, "startViewTransition");
});

function reduceMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reduce && query.includes("prefers-reduced-motion: reduce"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    })),
  );
}

function serve(calm: boolean) {
  fakeApi((url) => {
    if (url.pathname === "/api/settings") return Response.json({ ...settings, calmMode: calm });
    if (url.pathname.includes("/layers/")) return Response.json(layer);
    if (url.pathname.includes("/nodes/")) return Response.json(node);
    return Response.json(detail);
  });
}

async function followCourseMapCard() {
  const { router } = renderShell(readerPath(rig.uuid, node.id));
  fireEvent.click(await screen.findByRole("link", { name: /Back to the course map/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe(`/courses/${rig.uuid}`));
}

it("cross-fades when game elements are on", async () => {
  reduceMotion(false);
  serve(false);
  await followCourseMapCard();
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  const title = await screen.findByRole("heading", { level: 1, name: detail.title });
  expect(title.className).toContain("lr-vt-title");
  expect(document.querySelectorAll(".lr-vt-title")).toHaveLength(1);
});

it.each([
  ["game elements are off", true, false],
  ["the system asks for reduced motion", false, true],
])("navigates instantly when %s", async (_, calm, reduce) => {
  reduceMotion(reduce);
  serve(calm);
  await followCourseMapCard();
  expect(await screen.findByRole("heading", { level: 1, name: detail.title })).toBeTruthy();
  expect(start).not.toHaveBeenCalled();
});

it("names the lesson title for the shared title transition", async () => {
  reduceMotion(false);
  serve(false);
  renderShell(readerPath(rig.uuid, node.id));
  const title = await screen.findByRole("heading", { level: 1, name: node.title });
  expect(title.className).toContain("lr-vt-title");
  await screen.findByText("The opening beat");
  expect(document.querySelectorAll(".lr-vt-title")).toHaveLength(1);
});
