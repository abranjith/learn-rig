import type {
  ArenaRound,
  FilteredGradeResult,
  GradeFailure,
  ScenarioDetail,
  Submission,
} from "@learn-rig/contract";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readDraft } from "../../../src/lib/storage.js";
import { detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";

const HASH = `sha256:${"b".repeat(64)}`;
const JOB = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const PATH = `/courses/${rig.uuid}/challenges/sc-one`;
const API = `/api/rigs/${rig.uuid}`;

const rigDetail = {
  ...detail,
  manifest: {
    ...detail.manifest,
    mentor: { name: "Ada", voice: "warm" },
    boss: { flavor: "f", noun: "design" },
  },
};

function scenario(overrides: Partial<ScenarioDetail> = {}): ScenarioDetail {
  return {
    id: "sc-one",
    nodeId: "first-topic",
    trackId: "track-one",
    title: "Design a network",
    prompt: "Build it.\n\nMake it survive a zone outage.",
    template: [
      { id: "layout", label: "Layout", guidance: "Subnets and zones." },
      { id: "routing", label: "Routing", guidance: "Route tables." },
    ],
    dimensions: [
      { id: "isolation", label: "Isolation", maxScore: 3 },
      { id: "routing", label: "Routing", maxScore: 1 },
    ],
    maxScore: 4,
    passPoints: 3,
    contentHash: HASH,
    retired: false,
    revealed: false,
    attempts: [],
    ...overrides,
  };
}

function grade(
  round: 1 | 2,
  met: readonly string[],
  carried: readonly string[] = [],
): FilteredGradeResult {
  const props = [
    ["private", 2, "isolation"],
    ["public-lb", 1, "isolation"],
    ["egress", 1, "routing"],
  ] as const;
  const dimensions = (["isolation", "routing"] as const).map((dim) => {
    const properties = props
      .filter(([, , d]) => d === dim)
      .map(([id, points]) => ({
        id,
        text: met.includes(id) ? `TEXT ${id}` : null,
        points,
        met: met.includes(id),
        carried: carried.includes(id),
        evidence: met.includes(id) ? [{ section: "layout", quote: `quote for ${id}` }] : [],
      }));
    const score = properties.filter((p) => p.met).reduce((s, p) => s + p.points, 0);
    return {
      id: dim,
      label: dim === "isolation" ? "Isolation" : "Routing",
      score,
      maxScore: properties.reduce((s, p) => s + p.points, 0),
      properties,
    };
  });
  const score = dimensions.reduce((s, d) => s + d.score, 0);
  return {
    version: 1,
    scenario: { id: "sc-one", contentHash: HASH },
    round,
    dimensions,
    score,
    maxScore: 4,
    passPoints: 3,
    passed: score >= 3,
    summary: `Round ${round} summary.`,
    gaps: met.includes("egress")
      ? []
      : [{ section: "routing", properties: ["egress"], text: "No path for updates." }],
    followUps:
      round === 1
        ? [
            { n: 1, question: "How do updates arrive?", properties: ["egress"] },
            { n: 2, question: "What is public?", properties: ["public-lb"] },
          ]
        : [],
    grader: { opVersion: "1.0.0", agent: "claude-code", agentVersion: "2", model: "m" },
  };
}

function round(overrides: Partial<ArenaRound>): ArenaRound {
  return {
    roundNo: 1,
    status: "graded",
    answer: { sections: { layout: "my layout", routing: "my routing" } },
    jobId: JOB,
    firstPass: false,
    submittedAt: 1,
    gradedAt: 2,
    ...overrides,
  };
}

function submission(overrides: Partial<Submission>): Submission {
  return {
    id: 7,
    scenarioId: "sc-one",
    nodeId: "first-topic",
    state: "awaiting_followup",
    current: true,
    createdAt: Date.UTC(2026, 11, 16, 10),
    finishedAt: null,
    rounds: [round({ grade: grade(1, ["private"]) })],
    ...overrides,
  };
}

interface State {
  scenario: ScenarioDetail;
  submissions: Map<number, Submission[]>;
  posts: { path: string; body: unknown }[];
  calm?: boolean;
}
let state: State;

function serve() {
  return fakeApi(async (url, init) => {
    const path = url.pathname;
    const method = init.method ?? "GET";
    if (path === "/api/settings")
      return Response.json({ ...settings, calmMode: state.calm === true });
    if (path === `${API}/scenarios/sc-one` && method === "GET")
      return Response.json(state.scenario);
    if (path.startsWith(`${API}/submissions/`) && method === "GET") {
      const id = Number(path.split("/").at(-1));
      const queue = state.submissions.get(id);
      if (!queue?.length) return new Response(null, { status: 404 });
      const next = queue.length > 1 ? queue.shift() : queue[0];
      return Response.json(next);
    }
    if (method === "POST") {
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      state.posts.push({ path, body });
      // Finish answers with the finished attempt; every other write starts grading attempt 8.
      const finished = path.endsWith("/finish")
        ? state.submissions.get(Number(path.split("/").at(-2)))?.[0]
        : undefined;
      const reply =
        finished ??
        submission({
          id: 8,
          state: "grading",
          rounds: [round({ status: "grading", grade: undefined, gradedAt: null })],
        });
      if (!finished) {
        state.submissions.set(8, [reply]);
        // As the server does: the new attempt appears in the scenario's list at once.
        state.scenario = {
          ...state.scenario,
          attempts: [
            ...state.scenario.attempts,
            { id: 8, state: "grading", createdAt: 5, current: true },
          ],
        };
      }
      return new Response(JSON.stringify(reply), {
        status: path.endsWith("/finish") ? 200 : 202,
        headers: { "content-type": "application/json" },
      });
    }
    if (path.endsWith("/flags")) return Response.json([]);
    return Response.json(rigDetail);
  });
}

beforeEach(() => {
  localStorage.clear();
  state = { scenario: scenario(), submissions: new Map(), posts: [] };
});
afterEach(() => {
  localStorage.clear();
});

const field = (label: string) => screen.findByLabelText(label) as Promise<HTMLTextAreaElement>;

describe("the scenario header and answer form", () => {
  it("shows the prompt, what the mentor looks for, and labeled fields", async () => {
    serve();
    renderShell(PATH);
    expect(await screen.findByRole("heading", { level: 1, name: "Design a network" })).toBeTruthy();
    expect(screen.getByText("Make it survive a zone outage.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "What Coach Ada looks for" })).toBeTruthy();
    expect(screen.getByText("Pass mark: 3 of 4 points.")).toBeTruthy();
    expect(await field("Layout")).toBeTruthy();
    expect(await field("Routing")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Submit answer" }).hasAttribute("disabled")).toBe(
      true,
    );
  });

  it("keeps a draft across a remount and clears it after submit", async () => {
    serve();
    const first = renderShell(PATH);
    fireEvent.change(await field("Layout"), { target: { value: "two zones" } });
    await waitFor(() => expect(readDraft(rig.uuid, "sc-one")).toEqual({ layout: "two zones" }), {
      timeout: 2000,
    });
    first.unmount();
    const { router } = renderShell(PATH);
    expect((await field("Layout")).value).toBe("two zones");

    fireEvent.click(screen.getByRole("button", { name: "Submit answer" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Blank sections earn no points: Routing.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Submit" }));
    expect(await screen.findAllByText("Checking your answer…")).toBeTruthy();
    expect(state.posts).toEqual([
      {
        path: `${API}/scenarios/sc-one/submissions`,
        body: { sections: { layout: "two zones", routing: "" } },
      },
    ]);
    await waitFor(() => expect(readDraft(rig.uuid, "sc-one")).toEqual({}));
    expect(router.state.location.search).toBe("?attempt=8");
    expect(screen.getByRole("link", { name: "Open task" }).getAttribute("href")).toBe(
      `/activity/${JOB}`,
    );
  });

  it("disables Submit with a message when the answer is too long", async () => {
    serve();
    renderShell(PATH);
    fireEvent.change(await field("Layout"), { target: { value: "x".repeat(6001) } });
    expect(screen.getByRole("button", { name: "Submit answer" }).hasAttribute("disabled")).toBe(
      true,
    );
    expect(
      screen
        .getAllByRole("status")
        .some(({ textContent }) => textContent?.includes("The answer is too long")),
    ).toBe(true);
    expect(screen.getByText("6,001 / 6,000 characters")).toBeTruthy();
  });
});

describe("an attempt", () => {
  it("polls while grading and stops once graded", async () => {
    state.scenario = scenario({
      attempts: [{ id: 7, state: "grading", createdAt: 1, current: true }],
    });
    state.submissions.set(7, [
      submission({ state: "grading", rounds: [round({ status: "grading", gradedAt: null })] }),
      submission({}),
    ]);
    const fetcher = serve();
    renderShell(`${PATH}?attempt=7`);
    expect(await screen.findAllByText("Checking your answer…")).toBeTruthy();
    expect(await screen.findByText("Round 1 summary.", {}, { timeout: 4000 })).toBeTruthy();
    const calls = () =>
      fetcher.mock.calls.filter(([url]) => url.pathname === `${API}/submissions/7`).length;
    const after = calls();
    await act(() => new Promise((resolve) => setTimeout(resolve, 2500)));
    expect(calls()).toBe(after);
  }, 10_000);

  it("shows round 1 with the mentor, the score and the follow-up form, then finishes", async () => {
    state.submissions.set(7, [submission({})]);
    serve();
    renderShell(`${PATH}?attempt=7`);
    const mentor = await screen.findByRole("group", { name: "Message from Ada" });
    expect(within(mentor).getByText("Round 1 summary.")).toBeTruthy();
    expect(screen.getByText("2 / 4 points · pass mark 3")).toBeTruthy();
    expect(screen.getByText("No path for updates.")).toBeTruthy();
    expect(await field("1. How do updates arrive?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Answer follow-ups" }).hasAttribute("disabled")).toBe(
      true,
    );

    state.submissions.set(7, [
      submission({
        state: "final",
        finishedAt: 3,
        rounds: [
          round({
            grade: {
              ...grade(1, ["private"]),
              dimensions: grade(1, ["private", "public-lb", "egress"]).dimensions.map((d) => ({
                ...d,
                properties: d.properties.map((p) => ({ ...p, met: p.id === "private" })),
              })),
            },
          }),
        ],
        reference: "One VPC, two zones, NAT per zone.",
      }),
    ]);
    state.scenario = scenario({
      revealed: true,
      rubric: {
        dimensions: [
          {
            id: "isolation",
            label: "Isolation",
            properties: [
              { id: "private", text: "Tiers are private.", points: 2 },
              { id: "public-lb", text: "Only the balancer is public.", points: 1 },
            ],
          },
          {
            id: "routing",
            label: "Routing",
            properties: [{ id: "egress", text: "A path out.", points: 1 }],
          },
        ],
        passPoints: 3,
      },
      reference: "One VPC, two zones, NAT per zone.",
    });
    fireEvent.click(screen.getByRole("button", { name: "Finish without answering" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Your round 1 score stands, and the reference will be shown."),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Finish" }));
    expect(await screen.findByText("One VPC, two zones, NAT per zone.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "One valid design" })).toBeTruthy();
    expect(
      screen.getByText("Other answers that meet the same properties score just as well."),
    ).toBeTruthy();
    expect(await screen.findByText("Only the balancer is public.", { selector: "p" })).toBeTruthy();
    expect(state.posts.map(({ path }) => path)).toEqual([`${API}/submissions/7/finish`]);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("sends the follow-up answers that were written", async () => {
    state.submissions.set(7, [submission({})]);
    serve();
    renderShell(`${PATH}?attempt=7`);
    fireEvent.change(await field("1. How do updates arrive?"), {
      target: { value: "a NAT gateway" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Answer follow-ups" }));
    await waitFor(() =>
      expect(state.posts).toEqual([
        {
          path: `${API}/submissions/7/followup`,
          body: { answers: [{ question: 1, text: "a NAT gateway" }] },
        },
      ]),
    );
  });

  it("marks carried properties in round 2", async () => {
    state.submissions.set(7, [
      submission({
        state: "final",
        rounds: [
          round({ grade: grade(1, ["private"]) }),
          round({
            roundNo: 2,
            answer: { answers: [{ question: 1, text: "nat" }] },
            grade: grade(2, ["private", "egress"], ["private"]),
          }),
        ],
      }),
    ]);
    serve();
    renderShell(`${PATH}?attempt=7`);
    expect(await screen.findByText("Round 2 summary.")).toBeTruthy();
    expect(screen.getAllByText("· from round 1")).toHaveLength(1);
  });

  it.each([
    [true, false, true],
    [false, false, false],
    [true, true, false],
  ])("shows +50 XP when firstPass=%s and calm=%s: %s", async (firstPass, calm, shown) => {
    state.calm = calm;
    state.submissions.set(7, [
      submission({ rounds: [round({ firstPass, grade: grade(1, ["private", "public-lb"]) })] }),
    ]);
    serve();
    renderShell(`${PATH}?attempt=7`);
    expect(await screen.findByText("Round 1 summary.")).toBeTruthy();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByText("+50 XP") !== null).toBe(shown);
  });

  it("warns that an attempt answered an older version", async () => {
    state.submissions.set(7, [submission({ current: false })]);
    serve();
    renderShell(`${PATH}?attempt=7`);
    expect(await screen.findByText("This challenge has changed since this attempt.")).toBeTruthy();
  });
});

describe("failures and history", () => {
  const failed = (failure: GradeFailure) =>
    submission({ state: "failed", rounds: [round({ status: "failed", failure, gradedAt: null })] });

  it.each([
    [
      { code: "scenario_changed", message: "m" },
      "This challenge was updated after you answered",
      "Start again",
    ],
    [{ code: "usage_limited", message: "m", resetsAt: "5pm" }, "It resets at 5pm", "Retry"],
    [{ code: "agent_unavailable", message: "m" }, "rig grade --dry-run", "Retry"],
    [{ code: "auth_required", message: "m" }, "needs you to sign in", "Retry"],
    [{ code: "interrupted", message: "m" }, "Grading stopped before it finished", "Retry"],
    [{ code: "invalid_input", message: "m" }, "does not fit this challenge", undefined],
  ] as const)("explains %j", async (failure, text, button) => {
    state.submissions.set(7, [failed(failure)]);
    serve();
    renderShell(`${PATH}?attempt=7`);
    expect(
      await screen.findByText(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))),
    ).toBeTruthy();
    for (const name of ["Start again", "Retry"]) {
      expect(screen.queryByRole("button", { name }) !== null).toBe(name === button);
    }
  });

  it("starts again with the old sections in a new draft", async () => {
    state.submissions.set(7, [failed({ code: "scenario_changed", message: "m" })]);
    serve();
    const { router } = renderShell(`${PATH}?attempt=7`);
    fireEvent.click(await screen.findByRole("button", { name: "Start again" }));
    expect((await field("Layout")).value).toBe("my layout");
    expect(router.state.location.search).toBe("?attempt=new");
  });

  it("retries a failed round", async () => {
    state.submissions.set(7, [failed({ code: "agent_failed", message: "m" })]);
    serve();
    renderShell(`${PATH}?attempt=7`);
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(state.posts.map(({ path }) => path)).toEqual([`${API}/submissions/7/rounds/1/retry`]),
    );
  });

  it("lists past attempts with links", async () => {
    state.scenario = scenario({
      attempts: [
        {
          id: 3,
          state: "final",
          createdAt: Date.UTC(2026, 11, 1),
          score: 2,
          maxScore: 4,
          passed: false,
          current: false,
        },
        {
          id: 7,
          state: "final",
          createdAt: Date.UTC(2026, 11, 2),
          score: 4,
          maxScore: 4,
          passed: true,
          current: true,
        },
      ],
    });
    serve();
    renderShell(PATH);
    const history = (await screen.findByRole("heading", { name: "Your attempts" })).closest(
      "section",
    ) as HTMLElement;
    const links = within(history).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      `${PATH}?attempt=7`,
      `${PATH}?attempt=3`,
    ]);
    expect(within(history).getByText("Older version")).toBeTruthy();
    expect(within(history).getByText(/4 \/ 4 · Passed/)).toBeTruthy();
  });

  it("answers an unknown scenario with a not-found page", async () => {
    fakeApi((url) => {
      if (url.pathname === "/api/settings") return Response.json(settings);
      if (url.pathname.includes("/scenarios/"))
        return Response.json({ error: { code: "not_found", message: "x" } }, { status: 404 });
      return Response.json(rigDetail);
    });
    renderShell(PATH);
    expect(await screen.findByRole("heading", { name: "Challenge not found" })).toBeTruthy();
  });
});
