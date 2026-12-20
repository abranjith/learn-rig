import type { ReviewCard, ReviewRun, Today } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import { detail, fakeApi, rig, settings, summary, today } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const runId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const base = {
  rigUuid: rig.uuid,
  rigTitle: rig.title,
  nodeId: "first-topic",
  nodeTitle: "First topic",
  contentHash: `sha256:${"a".repeat(64)}`,
};
const choice: ReviewCard = {
  ...base,
  kind: "choice",
  itemId: "q-one",
  level: 0,
  bridgeId: null,
  prompt: "Which option?",
  options: [
    { id: "a", text: "Option A" },
    { id: "b", text: "Option B" },
  ],
  multiple: false,
};
const flashcard: ReviewCard = {
  ...base,
  kind: "flashcard",
  itemId: "fc-one",
  level: null,
  front: "Front side",
  back: "Back side",
};
const due: Today = {
  ...today,
  summary: {
    ...summary,
    xp: 30,
    streak: {
      freezes: { held: 0, max: 2 },
      covered: ["2026-12-23"],
      days: 2,
      best: 3,
      todayDone: true,
      atRisk: false,
    },
  },
  run: { cards: 2, minutes: 1 },
  due: {
    total: 2,
    newFlashcards: 1,
    byRig: [{ rigUuid: rig.uuid, rigId: rig.id, title: rig.title, due: 1, newFlashcards: 1 }],
  },
  suggestions: [
    {
      rigUuid: rig.uuid,
      rigTitle: rig.title,
      nodeId: "first-topic",
      nodeTitle: "First topic",
      level: "L0",
    },
  ],
};

type Handler = (url: URL, init: RequestInit) => Response | undefined;
function serve(
  todayValue: Today,
  handler: Handler = () => undefined,
  { calm = false }: { calm?: boolean } = {},
) {
  return fakeApi(
    (url, init) => {
      const custom = handler(url, init);
      if (custom) return custom;
      if (url.pathname === "/api/settings") return Response.json({ ...settings, calmMode: calm });
      if (url.pathname === "/api/today") return Response.json(todayValue);
      return Response.json(detail);
    },
    { progress: false },
  );
}
const body = (fetcher: ReturnType<typeof fakeApi>, suffix: string, index = 0) =>
  JSON.parse(
    String(
      fetcher.mock.calls.filter(([url]) => url.pathname.endsWith(suffix))[index]?.[1].body ?? "{}",
    ),
  );

it("shows the empty state", async () => {
  serve(today);
  renderShell("/review");
  expect(await screen.findByText("Nothing to review today. Continue your course.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Review" })).toBeTruthy();
  expect(screen.queryByText("Today's goals")).toBeNull();
  expect(screen.queryByRole("heading", { name: "Read next" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Start review" })).toBeNull();
});

it("shows the due counts, the header badge, progress and suggestions", async () => {
  serve({ ...due, unavailable: 1 });
  renderShell("/review");
  expect(await screen.findByText("2 cards due, including 1 new")).toBeTruthy();
  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  expect(within(nav).getByRole("link", { name: "Review, 2 due" })).toBeTruthy();
  expect(screen.getByText(/A streak saver kept your streak going on Wednesday/)).toBeTruthy();
  expect(within(screen.getByRole("main")).getByText("30 XP")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Your journey: Seed, 2-day streak" })).toBeTruthy();
  expect(screen.getByText(/waiting for an unavailable course/)).toBeTruthy();
  // Goals and "Read next" moved to Home.
  expect(screen.queryByRole("link", { name: "First topic" })).toBeNull();
  expect(readerPath(rig.uuid, "first-topic", "L0")).toContain("first-topic");
});

it("hides XP and streak chrome in calm mode", async () => {
  serve(due, undefined, { calm: true });
  renderShell("/review");
  expect(await screen.findByText("2 cards due, including 1 new")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("30 XP")).toBeNull());
  expect(screen.queryByText("2-day streak")).toBeNull();
});

function reviewHandler(run: ReviewRun, rating: (body: { itemId: string }) => Response): Handler {
  return (url, init) => {
    if (url.pathname === "/api/review-runs" && init.method === "POST")
      return Response.json(run, { status: 201 });
    if (url.pathname.endsWith("/ratings"))
      return rating(JSON.parse(String(init.body)) as { itemId: string });
    if (url.pathname.endsWith("/finish"))
      return Response.json({
        runId,
        rated: 2,
        recalled: 1,
        xpAwarded: 12,
        questsCompleted: [],
        durationMs: 480000,
        byRig: [{ rigUuid: rig.uuid, rigTitle: rig.title, rated: 2, recalled: 1 }],
        bestCombo: 2,
        longestHits: 4,
        comboBonusXp: 1,
      });
    return undefined;
  };
}

it("runs a review: a choice card, a flashcard rated with a key, then the summary", async () => {
  const fetcher = serve(
    due,
    reviewHandler({ runId, cards: [choice, flashcard] }, ({ itemId }) =>
      Response.json(
        itemId === "q-one"
          ? {
              rating: 3,
              correct: true,
              correctIds: ["a"],
              explanation: "A holds.",
              dueAt: 2,
              combo: 1,
              hits: 0,
              xpAwarded: 1,
            }
          : { rating: 3, dueAt: 2, combo: 1, hits: 0, xpAwarded: 1 },
      ),
    ),
  );
  renderShell("/review");
  expect(await screen.findByText("About 1 min · 2 cards")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Start review" }));
  expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
  expect(document.querySelector('[data-multiplier="1"]')).toBeTruthy();
  await waitFor(() => expect(document.activeElement?.id).toBe("review-heading"));
  fireEvent.click(screen.getByRole("radio", { name: /Option A/ }));
  fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
  expect(await screen.findByText("A holds.")).toBeTruthy();
  expect(body(fetcher, "/ratings")).toEqual({ rigUuid: rig.uuid, itemId: "q-one", choice: ["a"] });
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Card 2 of 2")).toBeTruthy();
  expect(screen.getByText("Front side")).toBeTruthy();
  expect(screen.queryByText("Back side")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show answer" }));
  expect(screen.getByText("Back side")).toBeTruthy();
  fireEvent.keyDown(window, { key: "3" });
  fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
  expect(body(fetcher, "/ratings", 1)).toEqual({ rigUuid: rig.uuid, itemId: "fc-one", rating: 3 });
  expect(await screen.findByRole("heading", { name: "Review finished" })).toBeTruthy();
  expect(screen.getByText("8 min")).toBeTruthy();
  expect(screen.getByText(/Best combo ×2/)).toBeTruthy();
  expect(screen.getByText(/2 rated · 1 recalled/)).toBeTruthy();
  expect(screen.getByText("+12 XP")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back to Review" }));
  expect(await screen.findByRole("button", { name: "Start review" })).toBeTruthy();
});

it("skips a card that answers 409 and hides XP in the summary in calm mode", async () => {
  serve(
    due,
    reviewHandler({ runId, cards: [flashcard, choice] }, ({ itemId }) =>
      itemId === "fc-one"
        ? Response.json({ error: { code: "already_rated", message: "x" } }, { status: 409 })
        : Response.json({
            rating: 1,
            correct: false,
            correctIds: ["a"],
            explanation: "",
            dueAt: 2,
            combo: 1,
            hits: 0,
            xpAwarded: 0,
          }),
    ),
    { calm: true },
  );
  renderShell("/review");
  expect(await screen.findByText("About 1 min · 2 cards")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Start review" }));
  fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
  fireEvent.click(screen.getByRole("button", { name: /Good/ }));
  expect(await screen.findByText("Card 2 of 2")).toBeTruthy();
  expect(document.querySelector('[data-pattern="combo-meter"]')).toBeNull();
  expect(screen.getByText("You already rated this card in this session.")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: /Option B/ }));
  fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
  expect(await screen.findByRole("heading", { name: "Review finished" })).toBeTruthy();
  expect(screen.queryByText("+12 XP")).toBeNull();
  expect(screen.queryByText(/Best combo/)).toBeNull();
  expect(screen.getByText("8 min")).toBeTruthy();
});

it("shows nothing_due as an error message", async () => {
  serve(due, (url, init) =>
    url.pathname === "/api/review-runs" && init.method === "POST"
      ? Response.json({ error: { code: "nothing_due", message: "x" } }, { status: 409 })
      : undefined,
  );
  renderShell("/review");
  expect(await screen.findByText("About 1 min · 2 cards")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Start review" }));
  expect(await screen.findByText("Nothing is due for review right now.")).toBeTruthy();
});
it("keeps the latest combo across card changes", async () => {
  let hits = 0;
  serve(
    due,
    reviewHandler(
      { runId, cards: Array.from({ length: 4 }, (_, i) => ({ ...flashcard, itemId: `fc-${i}` })) },
      () =>
        Response.json({
          rating: 3,
          dueAt: 2,
          xpAwarded: 1,
          hits: ++hits,
          combo: hits === 4 ? 2 : 1,
        }),
    ),
  );
  renderShell("/review");
  fireEvent.click(await screen.findByRole("button", { name: "Start review" }));
  for (let i = 0; i < 4; i++) {
    fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
    fireEvent.keyDown(window, { key: "3" });
  }
  await screen.findByRole("button", { name: "Finish" });
  expect(document.querySelector('[data-multiplier="2"]')).toBeTruthy();
});

it("starts one run from ?start=1 when cards are due and clears the parameter", async () => {
  const fetcher = serve(
    due,
    reviewHandler({ runId, cards: [choice, flashcard] }, () =>
      Response.json({ rating: 3, dueAt: 2, combo: 1, hits: 0, xpAwarded: 1 }),
    ),
  );
  const { router } = renderShell("/review?start=1");
  expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(router.state.historyAction).toBe("REPLACE");
  expect(
    fetcher.mock.calls.filter(
      ([url, init]) => url.pathname === "/api/review-runs" && init?.method === "POST",
    ),
  ).toHaveLength(1);
});

it("ignores ?start=1 when nothing is due", async () => {
  const fetcher = serve(today);
  const { router } = renderShell("/review?start=1");
  expect(await screen.findByText("Nothing to review today. Continue your course.")).toBeTruthy();
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(fetcher.mock.calls.some(([url]) => url.pathname === "/api/review-runs")).toBe(false);
});

it("waits until the learner leaves an active review", async () => {
  const current = { ...due };
  serve(
    current,
    reviewHandler({ runId, cards: [choice] }, () =>
      Response.json({
        rating: 3,
        correct: true,
        correctIds: ["a"],
        explanation: "A holds.",
        dueAt: 2,
        combo: 1,
        hits: 0,
        xpAwarded: 1,
      }),
    ),
  );
  renderShell("/review");
  fireEvent.click(await screen.findByRole("button", { name: "Start review" }));
  fireEvent.click(await screen.findByRole("radio", { name: /Option A/ }));
  current.summary = { ...current.summary, xp: 100, level: 2, levelStartXp: 100, nextLevelXp: 300 };
  fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
  await screen.findByText("A holds.");
  await screen.findByRole("link", { name: /Your journey: Sprout/ });
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: /Your journey: Sprout/ }));
  expect(await screen.findByRole("dialog", { name: "Your Seed became a Sprout" })).toBeTruthy();
});
