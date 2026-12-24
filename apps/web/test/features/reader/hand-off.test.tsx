import type { QuestionDraw } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import {
  detail,
  fakeApi,
  layer,
  mastery,
  node,
  progressDefaults,
  rig,
  settings,
} from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const track = detail.curriculum.tracks[0] as (typeof detail.curriculum.tracks)[number];
const coverageTrack = detail.coverage.tracks[0] as (typeof detail.coverage.tracks)[number];
const firstCoverage = coverageTrack.nodes[0] as (typeof coverageTrack.nodes)[number];
const withNext = {
  ...detail,
  curriculum: {
    ...detail.curriculum,
    tracks: [
      {
        ...track,
        nodes: [
          ...track.nodes,
          {
            id: "second-topic",
            title: "Second topic",
            role: "concept" as const,
            requires: [],
            retired: false,
          },
        ],
      },
    ],
  },
  coverage: {
    ...detail.coverage,
    tracks: [
      {
        ...coverageTrack,
        nodes: [
          ...coverageTrack.nodes,
          {
            ...firstCoverage,
            id: "second-topic",
            title: "Second topic",
            levels: { L0: "none", L1: "draft" },
          },
        ],
      },
    ],
  },
};

const draw: QuestionDraw = {
  items: ["one", "two"].map((id) => ({
    itemId: `q-${id}`,
    bridgeId: null,
    contentHash: layer.contentHash,
    prompt: `Question ${id}`,
    options: [
      { id: "a", text: "Right" },
      { id: "b", text: "Wrong" },
    ],
    multiple: false,
    status: "unanswered" as const,
    last: null,
  })),
  poolSize: 2,
  unansweredCount: 2,
  answeredCount: 0,
  flaggedCount: 0,
  personalBest: null,
  replayable: false,
};

function serve(
  options: {
    pages?: object;
    lessonMode?: "scroll" | "step";
    questions?: QuestionDraw;
    calmMode?: boolean;
    revealed?: Record<string, boolean>;
  } = {},
) {
  let answeredCount = 0;
  return fakeApi(
    (url, init) => {
      if (url.pathname === "/api/settings")
        return Response.json({
          ...settings,
          lessonMode: options.lessonMode ?? "scroll",
          calmMode: options.calmMode ?? settings.calmMode,
        });
      if (url.pathname.endsWith("/mastery") && options.revealed)
        return Response.json({ ...mastery, revealed: options.revealed });
      if (url.pathname.endsWith("/answers") && init.method === "POST") {
        answeredCount = 1;
        return Response.json({
          itemId: "q-one",
          correct: true,
          correctIds: ["a"],
          explanation: "Because.",
          xpAwarded: 10,
          practice: false,
          reviewItem: "created",
        });
      }
      if (url.pathname.endsWith("/questions")) {
        const base = options.questions ?? draw;
        return Response.json({
          ...base,
          answeredCount: Math.min(answeredCount, base.poolSize),
          unansweredCount: base.poolSize - Math.min(answeredCount, base.poolSize),
        });
      }
      const fallback = progressDefaults(url, init);
      if (fallback) return fallback;
      if (url.pathname.includes("/layers/")) return Response.json(layer);
      if (url.pathname.includes("/nodes/")) return Response.json(node);
      return Response.json(options.pages ?? detail);
    },
    { progress: false },
  );
}

it("hands off to the next topic's first written depth with the ink card", async () => {
  serve({ pages: withNext });
  renderShell(readerPath(rig.uuid, node.id));
  const card = await screen.findByRole("link", { name: /Next topic.*Second topic/ });
  expect(card.getAttribute("href")).toBe(readerPath(rig.uuid, "second-topic", "L1"));
  expect(card.getAttribute("data-pattern")).toBe("next-topic-card");
  expect(screen.queryByText("Back to the course map")).toBeNull();
  const next = screen.getByRole("region", { name: "Next topic" });
  expect(within(next).getByRole("button", { name: "Plan Explore" })).toBeTruthy();
  expect(
    within(next).getByText("Explore isn't part of this course yet. Plan it first, then write it."),
  ).toBeTruthy();
});

it("calls a next topic the map still hides Hidden topic, never by its title", async () => {
  serve({ pages: withNext, calmMode: false, revealed: { "second-topic": false } });
  renderShell(readerPath(rig.uuid, node.id));
  const card = await screen.findByRole("link", { name: /Next topic.*Hidden topic/ });
  expect(card.getAttribute("href")).toBe(readerPath(rig.uuid, "second-topic", "L1"));
  expect(screen.queryByText("Second topic")).toBeNull();
});

it("names a hidden next topic when game elements are off, as the map does", async () => {
  serve({ pages: withNext, calmMode: true, revealed: { "second-topic": false } });
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByRole("link", { name: /Next topic.*Second topic/ })).toBeTruthy();
});

it("orders the page as Check yourself, then Learn more, then Next topic", async () => {
  serve({ pages: withNext });
  renderShell(readerPath(rig.uuid, node.id));
  const check = await screen.findByRole("region", { name: "Check yourself" });
  const learnMore = screen.getByRole("region", { name: "Learn more" });
  const next = screen.getByRole("region", { name: "Next topic" });
  const follows = (a: Node, b: Node) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(follows(check, learnMore)).toBe(true);
  expect(follows(learnMore, next)).toBe(true);
});

it("keeps Learn more open in step mode when Check yourself appears", async () => {
  serve({ lessonMode: "step" });
  renderShell(readerPath(rig.uuid, node.id));
  const learnMore = await screen.findByRole("region", { name: "Learn more" });
  const section = learnMore.querySelector("details") as HTMLDetailsElement;
  section.open = true;
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue to questions" }));
  const check = await screen.findByRole("region", { name: "Check yourself" });
  expect(screen.getByRole("region", { name: "Learn more" })).toBe(learnMore);
  expect(section.open).toBe(true);
  expect(Boolean(check.compareDocumentPosition(learnMore) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(
    true,
  );
});

it("offers the course map after the last topic", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  const card = await screen.findByRole("link", { name: /Back to the course map/ });
  expect(card.getAttribute("href")).toBe(`/courses/${rig.uuid}`);
});

it("counts answers beside Check yourself", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  const region = await screen.findByRole("region", { name: "Check yourself" });
  expect(within(region).getByRole("heading", { level: 2, name: "Check yourself" })).toBeTruthy();
  expect(within(region).getByText("0 of 2 answered")).toBeTruthy();
  const first = region.querySelector('[data-question="question-q-one"]') as HTMLElement;
  fireEvent.click(within(first).getByRole("radio", { name: /Right/ }));
  fireEvent.click(within(first).getByRole("button", { name: "Check answer" }));
  await waitFor(() => expect(within(region).getByText("1 of 2 answered")).toBeTruthy());
});

it("shows Check yourself below the steps in scroll mode, without a finish button", async () => {
  serve();
  renderShell(readerPath(rig.uuid, node.id));
  expect(await screen.findByRole("region", { name: "Check yourself" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Finish lesson" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Continue to questions" })).toBeNull();
});

it("shows Check yourself after the last step in step mode", async () => {
  serve({ lessonMode: "step" });
  renderShell(readerPath(rig.uuid, node.id));
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  expect(screen.queryByRole("region", { name: "Check yourself" })).toBeNull();
  expect(screen.queryByRole("link", { name: /Back to the course map/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Continue to questions" }));
  expect(await screen.findByRole("region", { name: "Check yourself" })).toBeTruthy();
  expect(screen.getByRole("link", { name: /Back to the course map/ })).toBeTruthy();
});

it.each([
  [false, "Beat your best", "Best: 3 of 4"],
  [true, "Practise again", undefined],
] as const)("with calm %s links to %s", async (calm, label, best) => {
  fakeApi(
    (url, init) => {
      if (url.pathname === "/api/settings") return Response.json({ ...settings, calmMode: calm });
      if (url.pathname.endsWith("/questions"))
        return Response.json({
          ...draw,
          replayable: true,
          personalBest: { correct: 3, total: 4, at: 1 },
        });
      const fallback = progressDefaults(url, init);
      if (fallback) return fallback;
      if (url.pathname.includes("/layers/")) return Response.json(layer);
      if (url.pathname.includes("/nodes/")) return Response.json(node);
      return Response.json(detail);
    },
    { progress: false },
  );
  renderShell(readerPath(rig.uuid, node.id));
  const region = await screen.findByRole("region", { name: "Check yourself" });
  const link = await within(region).findByRole("link", { name: label });
  expect(link.getAttribute("href")).toContain("/replay");
  if (best) expect(within(region).getByText(best)).toBeTruthy();
  else expect(within(region).queryByText(/^Best:/)).toBeNull();
});
