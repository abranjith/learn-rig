import type { QuestionDraw } from "@learn-rig/contract";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import {
  detail,
  fakeApi,
  layer,
  node,
  progressDefaults,
  rig,
  settings,
} from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

type Entry = { target: Element; isIntersecting: boolean };
const observers: { callback: (entries: Entry[]) => void; targets: Element[] }[] = [];
class FakeObserver {
  readonly #record: { callback: (entries: Entry[]) => void; targets: Element[] };
  constructor(callback: (entries: Entry[]) => void) {
    this.#record = { callback, targets: [] };
    observers.push(this.#record);
  }
  observe(target: Element) {
    this.#record.targets.push(target);
  }
  disconnect() {
    this.#record.targets = [];
  }
}

function show(anchor: string, isIntersecting = true) {
  const target = document.getElementById(anchor);
  if (!target) throw new Error(`No section ${anchor}`);
  act(() => {
    for (const { callback, targets } of observers)
      if (targets.includes(target)) callback([{ target, isIntersecting }]);
  });
}

afterEach(() => {
  observers.length = 0;
  vi.unstubAllGlobals();
});

const draw: QuestionDraw = {
  items: [
    {
      itemId: "q-one",
      bridgeId: null,
      contentHash: layer.contentHash,
      prompt: "First question",
      options: [
        { id: "a", text: "Right" },
        { id: "b", text: "Wrong" },
      ],
      multiple: false,
      status: "unanswered",
      last: null,
    },
  ],
  poolSize: 1,
  unansweredCount: 1,
  answeredCount: 0,
  flaggedCount: 0,
  personalBest: null,
  replayable: false,
};

function serve(lessonMode: "scroll" | "step" = "scroll") {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  fakeApi(
    (url, init) => {
      if (url.pathname === "/api/settings") return Response.json({ ...settings, lessonMode });
      if (url.pathname.endsWith("/questions")) return Response.json(draw);
      const fallback = progressDefaults(url, init);
      if (fallback) return fallback;
      if (url.pathname.includes("/layers/")) return Response.json(layer);
      return Response.json(url.pathname.includes("/nodes/") ? node : detail);
    },
    { progress: false },
  );
}

const stepper = () => within(screen.getByRole("navigation", { name: "Lesson progress" }));
const stateOf = (name: string | RegExp) =>
  stepper().getByRole("link", { name }).getAttribute("data-state");

it("follows the reader's position through the stages", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  await waitFor(() => expect(stepper().getAllByRole("link")).toHaveLength(4));
  expect(stateOf("Quick guess")).toBe("current");
  await waitFor(() => expect(document.getElementById("lesson-check")).toBeTruthy());
  await waitFor(() =>
    expect(observers.some(({ targets }) => targets.some((t) => t.id === "lesson-check"))).toBe(
      true,
    ),
  );
  show("lesson-guess");
  show("lesson-check");
  expect(stateOf("Quick guess, done")).toBe("done");
  expect(stateOf("Learn · 2 steps, done")).toBe("done");
  expect(stateOf("Check yourself")).toBe("current");
  expect(stateOf("Next topic")).toBe("upcoming");
  show("lesson-check", false);
  show("lesson-guess", false);
  expect(stateOf("Check yourself")).toBe("current");
  show("lesson-learn");
  expect(stateOf("Learn · 2 steps")).toBe("current");
});

it("jumps to a stage's section and focuses its heading", async () => {
  serve();
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  renderShell(readerPath(rig.uuid, node.id));
  await waitFor(() => expect(stepper().getAllByRole("link")).toHaveLength(4));
  fireEvent.click(stepper().getByRole("link", { name: "Learn · 2 steps" }));
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Learn" }));
  expect(scroll).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
});

it("names the current step in step mode and leaves Check yourself for the end", async () => {
  serve("step");
  renderShell(readerPath(rig.uuid, node.id));
  await waitFor(() =>
    expect(stepper().getByRole("link", { name: "Learn · step 1 of 2" })).toBeTruthy(),
  );
  expect(document.getElementById("lesson-check")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(stepper().getByRole("link", { name: "Learn · step 2 of 2" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Continue to questions" }));
  expect(await screen.findByRole("region", { name: "Check yourself" })).toBeTruthy();
  expect(stateOf("Learn · step 2 of 2")).toBe("current");
  expect(stateOf("Quick guess, done")).toBe("done");
});
