import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  detail,
  emptyDraw,
  fakeApi,
  layer,
  mastery,
  node,
  progressDefaults,
  rig,
  settings,
  today,
} from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

vi.mock("@xyflow/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@xyflow/react")>();
  return {
    ...actual,
    ReactFlow: ({
      nodes,
    }: {
      nodes: { data: { topic?: { title: string; revealed: boolean } } }[];
    }) => <div>{nodes.map(({ data }) => (data.topic?.revealed ? data.topic.title : null))}</div>,
  };
});
const home = `/rigs/${rig.uuid}`;
const path = `${home}/nodes/${node.id}/L0`;
const best = { correct: 1, total: 2, at: 1 };
const item = {
  itemId: "q-one",
  bridgeId: null,
  contentHash: layer.contentHash,
  prompt: "Pick one",
  options: [
    { id: "a", text: "One" },
    { id: "b", text: "Two" },
  ],
  multiple: false,
  lastTime: "incorrect",
};
const runId = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const quest = { key: "read:1", kind: "read", target: 1, progress: 1, done: true, xp: 15 };
function serve() {
  let index = 0;
  fakeApi(
    (url, init) => {
      const p = url.pathname;
      if (p === "/api/settings") return Response.json({ ...settings, calmMode: true });
      if (p.endsWith("/mastery"))
        return Response.json({ ...mastery, revealed: { "first-topic": false } });
      if (p === "/api/today")
        return Response.json({
          ...today,
          quests: [quest, quest, quest],
          run: { cards: 1, minutes: 1 },
          due: { ...today.due, total: 1 },
        });
      if (p.endsWith("/questions"))
        return Response.json({
          ...emptyDraw,
          poolSize: 2,
          unansweredCount: 2,
          replayable: true,
          personalBest: best,
        });
      if (p.endsWith("/replays"))
        return Response.json({
          replayId: runId,
          previous: best,
          best,
          items: [item, { ...item, itemId: "q-two" }],
        });
      if (p.endsWith("/review-runs"))
        return Response.json({
          runId,
          cards: [
            {
              ...item,
              kind: "choice",
              rigUuid: rig.uuid,
              rigTitle: rig.title,
              nodeId: node.id,
              nodeTitle: node.title,
              level: 0,
            },
          ],
        });
      if (p.endsWith("/finish"))
        return Response.json({
          runId,
          rated: 1,
          recalled: 1,
          xpAwarded: 11,
          bestCombo: 1,
          longestHits: 1,
          durationMs: 1,
          comboBonusXp: 0,
          questsCompleted: [quest],
          byRig: [],
        });
      if (p.endsWith("/answers") || p.endsWith("/ratings")) {
        const complete = ++index === 2;
        return Response.json({
          itemId: item.itemId,
          position: index,
          total: 2,
          correct: true,
          correctIds: ["a"],
          explanation: "Good choice",
          xpAwarded: 10,
          practice: false,
          complete,
          result: complete ? "new_best" : null,
          score: complete ? { ...best, correct: 2 } : null,
          rating: 3,
          dueAt: 2,
          combo: 2,
          hits: 4,
        });
      }
      return (
        progressDefaults(url, init) ??
        Response.json(p.includes("/layers/") ? layer : p.includes("/nodes/") ? node : detail)
      );
    },
    { progress: false },
  );
}
async function click(name: string) {
  fireEvent.click(await screen.findByRole("button", { name }));
}
async function answer() {
  fireEvent.click(await screen.findByRole("radio", { name: /One/ }));
  await click("Check answer");
  await screen.findByText("Good choice");
}
it.each([
  ["header", "/today", "Review"],
  ["Today", "/today", "About 1 min · 1 card"],
  ["card", "/today", "Good choice"],
  ["summary", "/today", "under a minute"],
  ["home", home, rig.title],
  ["map", home, "First topic"],
  ["collection", `${home}/collection`, "Back to rig"],
  ["profile", "/profile", "Freezes held:"],
  ["handoff", path, "Practise all questions"],
  ["replay", `${path}/replay`, "You answered 2 of 2 correctly"],
] as const)("keeps learning visible on %s", async (view, url, label) => {
  serve();
  renderShell(url);
  if (view === "card" || view === "summary") {
    await click("Start review");
    await answer();
    if (view === "summary") {
      await click("Next");
      await click("Finish");
    }
  }
  if (view === "handoff") {
    await click("Next");
    await click("Continue to questions");
  }
  if (view === "replay") {
    await click("Start");
    for (let i = 0; i < 2; i++) {
      await answer();
      await click("Next");
    }
  }
  expect((await screen.findAllByText(label)).length).toBeGreaterThan(0);
  expect(
    document.querySelector(
      '[data-pattern="xp-counter"],[data-pattern="streak-badge"],[data-pattern="quest-list"],[data-pattern="combo-meter"],[data-pattern="codex-card"]',
    ),
  ).toBeNull();
  expect(
    screen.queryByText(
      /personal best|Best combo|Quest complete|Not yet discovered|Dimmed topics|Last time:|Bronze 0/i,
    ),
  ).toBeNull();
});
