import type { QuestionDraw } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { replay as replayPath } from "../../../src/routes/paths.js";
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

const items = ["one", "two"].map((id) => ({
  itemId: `q-${id}`,
  bridgeId: null,
  contentHash: layer.contentHash,
  prompt: `Question ${id}`,
  options: [
    { id: "a", text: `${id} right` },
    { id: "b", text: `${id} wrong` },
  ],
  multiple: false,
}));
const best = { correct: 1, total: 2, at: 1 };
const draw: QuestionDraw = {
  items: items.map((item) => ({ ...item, status: "unanswered" as const, last: null })),
  poolSize: 2,
  unansweredCount: 2,
  answeredCount: 0,
  flaggedCount: 0,
  personalBest: best,
  replayable: true,
};

function serve({ calm = false, expire = false }: { calm?: boolean; expire?: boolean } = {}) {
  let answers = 0;
  return fakeApi(
    (url, init) => {
      if (url.pathname === "/api/settings") return Response.json({ ...settings, calmMode: calm });
      if (url.pathname.endsWith("/questions")) return Response.json(draw);
      if (url.pathname.endsWith("/replays"))
        return Response.json({
          replayId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
          items: items.map((item) => ({ ...item, lastTime: "incorrect" })),
          previous: { correct: 0, total: 2, at: 1 },
          best,
        });
      if (url.pathname.endsWith("/answers")) {
        if (expire)
          return Response.json(
            { error: { code: "replay_not_found", message: "Gone" } },
            { status: 404 },
          );
        answers++;
        const complete = answers === 2;
        return Response.json({
          itemId: `q-${answers === 1 ? "one" : "two"}`,
          correct: true,
          correctIds: ["a"],
          explanation: "Because.",
          xpAwarded: 0,
          practice: true,
          reviewItem: "created",
          complete,
          total: 2,
          position: answers,
          score: complete ? { correct: 2, total: 2, at: 2 } : null,
          result: complete ? "new_best" : null,
        });
      }
      const fallback = progressDefaults(url, init);
      if (fallback) return fallback;
      if (url.pathname.includes("/nodes/")) return Response.json(node);
      return Response.json(detail);
    },
    { progress: false },
  );
}

async function answerAll() {
  for (const id of ["one", "two"]) {
    fireEvent.click(await screen.findByRole("radio", { name: new RegExp(`${id} right`) }));
    fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  }
}

it("shows Beat your best with a scoreboard when game elements are on", async () => {
  serve();
  renderShell(replayPath(rig.uuid, node.id, 0));
  expect(
    await screen.findByRole("heading", { level: 1, name: "Beat your best · First topic" }),
  ).toBeTruthy();
  expect(screen.getByText("Your best: 1 of 2")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  const board = await screen.findByRole("region", { name: "Scores" });
  expect(
    within(board)
      .getAllByRole("definition")
      .map((value) => value.textContent),
  ).toEqual(["1 of 2", "0 of 2", "None yet"]);
  await answerAll();
  expect(await screen.findByText("You answered 2 of 2 correctly")).toBeTruthy();
  expect(screen.getByText("New best: 2 of 2")).toBeTruthy();
  const round = screen
    .getByRole("region", { name: "Scores" })
    .querySelector('[data-score="round"]') as HTMLElement;
  expect(round.textContent).toContain("2 of 2");
  expect(round.dataset.emphasis).toBe("new-best");
  expect(screen.getByRole("button", { name: "Beat your best" })).toBeTruthy();
});

it("keeps Practise again plain when game elements are off", async () => {
  serve({ calm: true });
  renderShell(replayPath(rig.uuid, node.id, 0));
  expect(
    await screen.findByRole("heading", { level: 1, name: "Practise again · First topic" }),
  ).toBeTruthy();
  expect(screen.queryByText(/Your best/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  await answerAll();
  expect(await screen.findByText("You answered 2 of 2 correctly")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Scores" })).toBeNull();
  expect(screen.queryByText(/New best/)).toBeNull();
  expect(screen.queryByText(/Beat your best/)).toBeNull();
  expect(screen.getByRole("button", { name: "Practise again" })).toBeTruthy();
});

it("keeps Start and Back apart in one row, with Back shown once", async () => {
  serve();
  renderShell(replayPath(rig.uuid, node.id, 0));
  const start = await screen.findByRole("button", { name: "Start" });
  const back = screen.getByRole("link", { name: "Back to the lesson" });
  expect(start.parentElement).toBe(back.parentElement);
  expect(start.parentElement?.className).toContain("gap-4");
  expect(back.className).toContain("border");
  expect(start.tabIndex).toBe(0);
  expect(back.getAttribute("href")).toContain(`/topics/${node.id}`);
  fireEvent.click(start);
  await screen.findByRole("region", { name: "Scores" });
  expect(screen.getAllByRole("link", { name: "Back to the lesson" })).toHaveLength(1);
});

it("explains an expired session and keeps Start", async () => {
  serve({ expire: true });
  renderShell(replayPath(rig.uuid, node.id, 0));
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  fireEvent.click(await screen.findByRole("radio", { name: /one right/ }));
  fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByText("This practice session expired. Start again.")).toBeTruthy(),
  );
  expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
});
