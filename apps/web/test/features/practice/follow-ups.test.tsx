import type { AnswerResult, DrawnQuestion, QuestionDraw } from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { lesson as readerPath } from "../../../src/routes/paths.js";
import {
  detail,
  emptyDraw,
  fakeApi,
  layer,
  node,
  progressDefaults,
  rig,
  settings,
} from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const question = (itemId: string, prompt: string): DrawnQuestion => ({
  itemId,
  bridgeId: null,
  contentHash: layer.contentHash,
  prompt,
  options: [
    { id: "a", text: `${prompt} right` },
    { id: "b", text: `${prompt} wrong` },
  ],
  multiple: false,
  status: "unanswered",
  last: null,
});
const draw: QuestionDraw = {
  items: [question("q-one", "First question"), question("q-two", "Second question")],
  poolSize: 2,
  unansweredCount: 2,
  answeredCount: 0,
  flaggedCount: 0,
  personalBest: null,
  replayable: false,
};
const result = (itemId: string, correct: boolean, extra: Partial<AnswerResult> = {}) => ({
  itemId,
  correct,
  correctIds: ["a"],
  explanation: "Because the first option holds.",
  xpAwarded: correct ? 10 : 0,
  practice: false,
  reviewItem: "created",
  ...extra,
});

type Handler = (url: URL, init: RequestInit) => Response | undefined;
function serve(handler: Handler = () => undefined, options: { calm?: boolean } = {}) {
  return fakeApi(
    (url, init) => {
      const custom = handler(url, init);
      if (custom) return custom;
      if (url.pathname === "/api/settings")
        return Response.json({ ...settings, calmMode: options.calm ?? false, lessonMode: "step" });
      if (url.pathname.endsWith("/questions")) return Response.json(draw);
      const fallback = progressDefaults(url, init);
      if (fallback) return fallback;
      if (url.pathname.includes("/layers/")) return Response.json(layer);
      return Response.json(url.pathname.includes("/nodes/") ? node : detail);
    },
    { progress: false },
  );
}
const posts = (fetcher: ReturnType<typeof fakeApi>, suffix: string) =>
  fetcher.mock.calls.filter(
    ([url, init]) => url.pathname.endsWith(suffix) && init.method === "POST",
  );

async function finishLayer() {
  renderShell(readerPath(rig.uuid, node.id));
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(await screen.findByRole("button", { name: "Continue to questions" }));
  return screen.findByRole("region", { name: "Check yourself" });
}

it("records the read once and shows the two drawn questions", async () => {
  const fetcher = serve();
  const region = await finishLayer();
  expect(within(region).getByText("First question")).toBeTruthy();
  expect(within(region).getByText("Second question")).toBeTruthy();
  expect(within(region).getByText("0 of 2 answered")).toBeTruthy();
  await waitFor(() => expect(posts(fetcher, "/read")).toHaveLength(1));
  expect(JSON.parse(String(posts(fetcher, "/read")[0]?.[1].body))).toEqual({
    contentHash: layer.contentHash,
  });
  expect(within(region).queryByRole("button", { name: "Add practice" })).toBeNull();
});

it("keeps the Finish lesson label and shows the empty state without questions", async () => {
  serve((url) => (url.pathname.endsWith("/questions") ? Response.json(emptyDraw) : undefined));
  renderShell(readerPath(rig.uuid, node.id));
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(await screen.findByRole("button", { name: "Finish lesson" }));
  expect(await screen.findByText("No questions for this lesson yet.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Add practice" })).toBeTruthy();
});

it("posts the answer, shows the result and +10 XP, and offers a reset", async () => {
  const fetcher = serve((url, init) => {
    if (url.pathname.endsWith("/answers") && init.method === "POST")
      return Response.json(result(JSON.parse(String(init.body)).itemId, true));
    return undefined;
  });
  const region = await finishLayer();
  const first = within(region).getByText("First question").closest("[data-pattern]") as HTMLElement;
  fireEvent.click(within(first).getByRole("radio", { name: /First question right/ }));
  fireEvent.click(within(first).getByRole("button", { name: "Check answer" }));
  expect(await within(region).findByText("+10 XP")).toBeTruthy();
  expect(within(region).getByText("Correct")).toBeTruthy();
  expect(JSON.parse(String(posts(fetcher, "/answers")[0]?.[1].body))).toEqual({
    itemId: "q-one",
    choice: ["a"],
  });
  expect(within(region).getByText("1 of 2 answered")).toBeTruthy();
  expect(within(region).getByRole("button", { name: "Reset questions" })).toBeTruthy();
});

it("shows the right option and explanation for a wrong answer", async () => {
  serve((url, init) =>
    url.pathname.endsWith("/answers") && init.method === "POST"
      ? Response.json(result("q-two", false))
      : undefined,
  );
  const region = await finishLayer();
  const second = within(region)
    .getByText("Second question")
    .closest("[data-pattern]") as HTMLElement;
  fireEvent.click(within(second).getByRole("radio", { name: /Second question wrong/ }));
  fireEvent.click(within(second).getByRole("button", { name: "Check answer" }));
  expect(await within(region).findByText("Because the first option holds.")).toBeTruthy();
  expect(within(region).getByText("Not quite")).toBeTruthy();
  expect(within(second).getAllByText(/correct answer/i).length).toBeGreaterThan(0);
});

it("hides XP and practice labels in calm mode", async () => {
  serve(
    (url, init) =>
      url.pathname.endsWith("/answers") && init.method === "POST"
        ? Response.json(result("q-one", true))
        : undefined,
    { calm: true },
  );
  const region = await finishLayer();
  fireEvent.click(within(region).getByRole("radio", { name: /First question right/ }));
  fireEvent.click(
    within(region).getAllByRole("button", { name: "Check answer" })[0] as HTMLElement,
  );
  expect(await within(region).findByText("Correct")).toBeTruthy();
  expect(within(region).queryByText(/^\+\d+ XP$/)).toBeNull();
  expect(within(region).queryByText("Practice: no XP")).toBeNull();
});

it("shows a 409 under the question", async () => {
  serve((url, init) =>
    url.pathname.endsWith("/answers") && init.method === "POST"
      ? Response.json({ error: { code: "already_answered", message: "x" } }, { status: 409 })
      : undefined,
  );
  const region = await finishLayer();
  fireEvent.click(within(region).getByRole("radio", { name: /First question right/ }));
  fireEvent.click(
    within(region).getAllByRole("button", { name: "Check answer" })[0] as HTMLElement,
  );
  expect(
    await within(region).findByText(
      "You already answered this question. Reset the questions to try again.",
    ),
  ).toBeTruthy();
});

it("resets answered questions and refetches the draw", async () => {
  let reset = false;
  const answered: QuestionDraw = {
    ...draw,
    unansweredCount: 1,
    answeredCount: 1,
    items: [
      {
        ...(draw.items[0] as DrawnQuestion),
        status: "answered",
        last: { choice: ["a"], correct: true, correctIds: ["a"], explanation: "Shown." },
      },
      draw.items[1] as DrawnQuestion,
    ],
  };
  const fetcher = serve((url, init) => {
    if (url.pathname.endsWith("/reset") && init.method === "POST") {
      reset = true;
      return Response.json({ reset: true });
    }
    if (url.pathname.endsWith("/questions")) return Response.json(reset ? draw : answered);
    return undefined;
  });
  const region = await finishLayer();
  expect(within(region).getByText("Shown.")).toBeTruthy();
  fireEvent.click(within(region).getByRole("button", { name: "Reset questions" }));
  await waitFor(() => expect(within(region).getByText("0 of 2 answered")).toBeTruthy());
  expect(within(region).queryByText("Shown.")).toBeNull();
  expect(posts(fetcher, "/reset")).toHaveLength(1);
});

it("reports a question with its own target and hash and marks it reported", async () => {
  const fetcher = serve((url, init) =>
    url.pathname.endsWith("/flags") && init.method === "POST"
      ? Response.json(
          {
            id: 1,
            nodeId: node.id,
            target: { type: "question", level: 0, itemId: "q-one" },
            reason: "unclear",
            note: null,
            createdAt: 1,
          },
          { status: 201 },
        )
      : undefined,
  );
  const region = await finishLayer();
  const first = within(region).getByText("First question").closest("[data-pattern]") as HTMLElement;
  fireEvent.click(
    within(first).getByRole("button", { name: "Report a problem with this question" }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("First question")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("radio", { name: "Unclear" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Send report" }));
  expect(await within(region).findByText(/Reported/)).toBeTruthy();
  expect(JSON.parse(String(posts(fetcher, "/flags")[0]?.[1].body))).toEqual({
    nodeId: node.id,
    contentHash: layer.contentHash,
    reason: "unclear",
    target: { type: "question", level: 0, itemId: "q-one" },
  });
});

it("generates new questions once everything is answered and refetches when the job succeeds", async () => {
  const done: QuestionDraw = { ...draw, unansweredCount: 0, answeredCount: 2 };
  const job = {
    id: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    op: "quiz",
    opVersion: null,
    origin: "shell",
    rigUuid: rig.uuid,
    rigId: rig.id,
    args: { node: node.id, level: "L0", count: 2 },
    status: "succeeded",
    exitCode: 0,
    decision: null,
    decidedAt: null,
    revertJobId: null,
    parentJobId: null,
    startedAt: 100,
    endedAt: 200,
    createdAt: 100,
    updatedAt: 200,
    commits: [],
  };
  const drawn = vi.fn(() => Response.json(done));
  const fetcher = serve((url, init) => {
    if (url.pathname.endsWith("/generate")) return Response.json(job, { status: 202 });
    if (url.pathname.startsWith("/api/jobs/")) return Response.json(job);
    if (url.pathname.endsWith("/questions") && init.method !== "POST") return drawn();
    return undefined;
  });
  const region = await finishLayer();
  expect(
    within(region).getByText("This runs the configured agent and may cost money."),
  ).toBeTruthy();
  fireEvent.click(within(region).getByRole("button", { name: "Add practice" }));
  await waitFor(() => expect(drawn.mock.calls.length).toBeGreaterThan(1));
  expect(posts(fetcher, "/generate")).toHaveLength(1);
  expect(await within(region).findAllByText(/Add practice/)).toBeTruthy();
});

it.each([true, false])("offers an explicit full-pool session, calm=%s", async (calm) => {
  const best = { correct: 1, total: 2, at: 1 };
  const fetcher = serve(
    (url) => {
      if (url.pathname.endsWith("/questions"))
        return Response.json({ ...draw, personalBest: best, replayable: true });
      if (url.pathname.endsWith("/replays"))
        return Response.json({
          replayId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
          items: draw.items.map((q) => ({ ...q, lastTime: "incorrect" })),
          previous: best,
          best,
        });
      if (url.pathname.endsWith("/answers")) {
        const complete = posts(fetcher, "/answers").length === 2;
        return Response.json({
          ...result("q-one", true),
          complete,
          total: 2,
          position: complete ? 2 : 1,
          score: complete ? { ...best, correct: 2 } : null,
          result: complete ? "new_best" : null,
        });
      }
      return undefined;
    },
    { calm },
  );
  const region = await finishLayer();
  expect(Boolean(within(region).queryByText("Best: 1 of 2"))).toBe(!calm);
  fireEvent.click(
    within(region).getByRole("link", {
      name: calm ? "Practise again" : "Beat your best",
    }),
  );
  expect(
    await screen.findByRole("heading", {
      level: 1,
      name: `${calm ? "Practise again" : "Beat your best"} · First topic`,
    }),
  ).toBeTruthy();
  const start = await screen.findByRole("button", { name: "Start" });
  expect(start.parentElement?.className).toContain("gap-4");
  expect(screen.getByRole("link", { name: "Back to the lesson" }).parentElement).toBe(
    start.parentElement,
  );
  expect(posts(fetcher, "/replays")).toHaveLength(0);
  fireEvent.click(start);
  for (const n of [1, 2]) {
    expect(await screen.findByText(`Question ${n} of 2`)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /right/ }));
    fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
    const next = await screen.findByRole("button", { name: "Next" });
    expect(Boolean(screen.queryByText("Last time: missed"))).toBe(!calm);
    fireEvent.click(next);
  }
  expect(await screen.findByText("You answered 2 of 2 correctly")).toBeTruthy();
  expect(Boolean(screen.queryByText("New best: 2 of 2"))).toBe(!calm);
});
it("restarts after an expired replay", async () => {
  serve((url) => {
    if (url.pathname.endsWith("/questions")) return Response.json({ ...draw, replayable: true });
    if (url.pathname.endsWith("/replays"))
      return Response.json({
        replayId: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
        items: draw.items.map((q) => ({ ...q, lastTime: null })),
        previous: null,
        best: null,
      });
    if (url.pathname.endsWith("/answers"))
      return Response.json(
        { error: { code: "replay_not_found", message: "expired" } },
        { status: 404 },
      );
    return undefined;
  });
  renderShell(`${readerPath(rig.uuid, node.id, "L0")}/replay`);
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  fireEvent.click(await screen.findByRole("radio", { name: /right/ }));
  fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
  expect(await screen.findByText(/This practice session expired/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(await screen.findByText("Question 1 of 2")).toBeTruthy();
});
