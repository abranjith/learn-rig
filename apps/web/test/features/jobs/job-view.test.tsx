import { JOB_OPS, type Job, type JobLogEvent, jobLogEventSchema } from "@learn-rig/contract";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cliCommand, opLabel } from "../../../src/features/jobs/describe.js";
import { build, detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { id, jobFixture } from "./fixtures.js";

const mock = vi.hoisted(() => ({
  callbacks: undefined as { onReset(): void; onOutput(data: string): void } | undefined,
  events: [] as JobLogEvent[],
  child: undefined as { job: Job; events: JobLogEvent[] } | undefined,
  input: vi.fn(),
  logs: new Map<string, readonly JobLogEvent[] | Error>(),
}));
vi.mock("../../../src/features/jobs/stream.js", () => ({
  readJobEvents: async (id: string) => {
    const log = mock.logs.get(id) ?? [];
    if (log instanceof Error) throw log;
    return log;
  },
  useJobStream: (_id: string, callbacks: typeof mock.callbacks) => {
    mock.callbacks = callbacks;
    return {
      events: mock.events,
      child: mock.child,
      connection: "open",
      send: mock.input,
      resize() {},
      truncated: false,
    };
  },
}));
vi.mock("../../../src/features/jobs/terminal/index.js", () => ({
  XtermTerminal: ({ inputEnabled }: { inputEnabled: boolean }) => (
    <section aria-label="Output from the command line" data-enabled={inputEnabled}>
      Terminal mock
    </section>
  ),
}));

const route = `/activity/${id}`;
const apiRoute = `/api/jobs/${id}`;
function serveJob(routes: Record<string, unknown> = {}) {
  return fakeApi((url, init) => {
    const value =
      routes[`${init.method ?? "GET"} ${url.pathname}`] ??
      routes[url.pathname] ??
      (url.pathname === "/api/settings" ? settings : undefined);
    return value === undefined ? new Response(null, { status: 404 }) : Response.json(value);
  });
}
const taskEvent = jobLogEventSchema.parse({
  v: 1,
  seq: 0,
  jobId: id,
  at: "2026-12-16T00:00:00.000Z",
  type: "task_start",
  taskId: "topic",
  scope: "node:topic",
  attempt: 1,
});

beforeEach(() => {
  mock.events = [];
  mock.child = undefined;
  mock.callbacks = undefined;
  mock.logs = new Map();
});
/** A closed section makes its content once the browser says that it opened. */
const openSection = async (title: string) => {
  const section = (await screen.findByText(title)).closest("details") as HTMLDetailsElement;
  fireEvent.click(section.querySelector("summary") as HTMLElement);
  await waitFor(() => expect(section.children.length).toBeGreaterThan(1));
};
const steps = () => within(screen.getByRole("list", { name: "Steps" }));
const main = () => document.querySelector("main")?.textContent ?? "";

it("renders a running terminal, switches to plain text and cancels", async () => {
  mock.events = [taskEvent];
  const request = serveJob({
    [apiRoute]: jobFixture({ status: "running" }),
    [`POST ${apiRoute}/cancel`]: jobFixture({ status: "cancelled" }),
  });
  renderShell(route);
  await screen.findByRole("heading", { level: 1, name: "Mark as checked" });
  // The terminal is there for those who want it, and made only then.
  expect(screen.queryByText("Terminal mock")).toBeNull();
  await openSection("Technical details");
  const terminal = await screen.findByRole("region", { name: "Output from the command line" });
  expect(terminal.dataset.enabled).toBe("true");
  expect(steps().getByText("topic")).toBeTruthy();
  act(() => mock.callbacks?.onOutput("\x1b[31mReviewing\x1b[0m"));
  fireEvent.click(screen.getByRole("switch", { name: "Show as text" }));
  expect(screen.getByRole("region", { name: "Output from the command line" }).textContent).toBe(
    "Reviewing",
  );
  fireEvent.click(screen.getByRole("button", { name: "Stop task" }));
  const status = document.querySelector<HTMLElement>('[data-pattern="job-status"]');
  expect(await within(status as HTMLElement).findByText("Stopped")).toBeTruthy();
  expect(
    request.mock.calls.some(
      ([url, init]) => url.pathname.endsWith("/cancel") && init.method === "POST",
    ),
  ).toBe(true);
});

it("says what the running task is doing, without announcing every step", async () => {
  const event = (seq: number, data: object) =>
    jobLogEventSchema.parse({
      v: 1,
      jobId: id,
      at: taskEvent.at,
      taskId: "topic",
      attempt: 1,
      seq,
      ...data,
    });
  mock.events = [
    event(0, { type: "task_start", scope: "node:first-topic/L0" }),
    event(1, {
      type: "agent_event",
      event: {
        type: "tool_call",
        seq: 0,
        tool: { kind: "web_fetch", url: "https://docs.example.org/page" },
      },
    }),
  ];
  const served: Record<string, unknown> = {
    [apiRoute]: jobFixture({ status: "running" }),
    [`/api/rigs/${rig.uuid}`]: detail,
  };
  serveJob(served);
  const { unmount } = renderShell(route);
  // The first text can still name the scope, because the course loads after the task.
  const line = await screen.findByText(
    "Reading docs.example.org for First topic (Start)",
    {},
    { timeout: 4000 },
  );
  expect(line.closest('[role="status"], [aria-live]')).toBeNull();
  expect(steps().getByText("First topic (Start)")).toBeTruthy();
  unmount();
  served[apiRoute] = jobFixture({ status: "succeeded" });
  renderShell(route);
  expect(await screen.findByText("Done")).toBeTruthy();
  expect(screen.queryByTestId("now-line")).toBeNull();
});

it.each([
  ["succeeded", "Done"],
  ["failed", "The task failed"],
  ["cancelled", "Stopped"],
  ["interrupted", "The task stopped without finishing"],
] as const)("renders %s status and CLI guidance", async (status, message) => {
  serveJob({ [apiRoute]: jobFixture({ status, exitCode: status === "failed" ? 1 : null }) });
  renderShell(route);
  expect(await screen.findByText(new RegExp(message))).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Stop task" })).toBeNull();
  await openSection("Technical details");
  expect(screen.getByText(`rig review ${rig.id}`)).toBeTruthy();
  expect(screen.getByText(id)).toBeTruthy();
});

it("shows CLI progress and links between a revert and its original job", async () => {
  const original = "01ARZ3NDEKTSV4RRFFQ69G5FAK";
  const revert = "01ARZ3NDEKTSV4RRFFQ69G5FAM";
  mock.events = [taskEvent];
  serveJob({
    [apiRoute]: jobFixture({
      origin: "cli",
      op: "revert",
      args: { job: original },
      revertJobId: revert,
    }),
    [`/api/jobs/${original}`]: jobFixture({ id: original }),
    [`/api/jobs/${revert}`]: jobFixture({ id: revert, op: "revert" }),
  });
  renderShell(route);
  await openSection("Technical details");
  expect(screen.getByText(/output was not recorded/)).toBeTruthy();
  expect(steps().getByText("topic")).toBeTruthy();
  expect(
    screen
      .getAllByRole("link", { name: /^(?:Mark as checked|Undo)$/ })
      .map((link) => [link.parentElement?.textContent, link.getAttribute("href")]),
  ).toEqual([
    ["Undoes: Mark as checked", `/activity/${original}`],
    ["Undone by: Undo", `/activity/${revert}`],
  ]);
});

it("shows an invalid job ID as not found", async () => {
  serveJob();
  renderShell("/activity/invalid");
  expect(await screen.findByRole("heading", { name: "Task not found" })).toBeTruthy();
});

it.each([
  [
    "author",
    { level: "L1", tracks: ["one", "two"], regenerate: true },
    "rig author paper --level L1 --track one --track two --regenerate",
  ],
  [
    "assess",
    { what: "scenarios", node: "boss", count: 2 },
    "rig assess paper --what scenarios --node boss --count 2",
  ],
  ["quiz", { node: "one", level: "L0" }, "rig quiz paper --node one --level L0"],
  ["refresh", { node: "one", checkOnly: true }, "rig refresh paper --node one --check-only"],
  ["next", { limit: 5, flags: { dryRun: true } }, "rig next paper --limit 5 --dry-run"],
  ["review", { bridges: false }, "rig review paper --no-bridges"],
  ["revise", {}, 'rig revise paper "<note>"'],
  ["revise", { note: 'Add "examples"' }, 'rig revise paper "Add \\"examples\\""'],
  ["approve", {}, "rig approve paper"],
  [
    "bridge-add",
    { bridge: "some-bridge", label: "From here" },
    'rig bridge add paper some-bridge --label "From here"',
  ],
  ["revert", { job: id }, `rig revert ${id}`],
  ["new", {}, "rig new paper"],
  // The log leaves out the topic, goal and prior knowledge.
  [
    "new",
    { id: "tea", license: "CC-BY-4.0", research: true, avoid: ["forum.example"], startPages: [] },
    "rig new tea --license CC-BY-4.0 --avoid forum.example",
  ],
  ["new", { id: "tea", research: false }, "rig new tea --no-research"],
  ["build", { approve: true }, "rig build paper --approve"],
  [
    "build",
    { pauseAfterPart: true, maxTotalUsd: 20 },
    "rig build paper --pause-after-part --max-total-usd 20",
  ],
  ["build", { pauseAfterPart: false }, "rig build paper"],
  ["research", { mode: "open", redo: false }, "rig research paper"],
  [
    "research",
    { mode: "notes", tracks: ["one", "two"], redo: true },
    "rig research paper --track one --track two",
  ],
  ["plan-edit", { edits: [{ type: "contract-range", range: "^1.3.0" }] }, "rig research paper"],
  ["revise", { note: "More wind", noResearch: true }, 'rig revise paper --no-research "More wind"'],
  ...(
    [
      [{ type: "remove-topic", topic: "soil" }, "--remove-topic soil"],
      [{ type: "remove-chapter", chapter: "stems" }, "--remove-chapter stems"],
      [
        { type: "order-topics", chapter: "roots", topics: ["water", "soil"] },
        '--order-topics "roots=water,soil"',
      ],
      [{ type: "order-chapters", chapters: ["b", "a"] }, '--order-chapters "b,a"'],
      [{ type: "drop-depth", chapter: "roots", level: "L2" }, '--drop-depth "roots=L2"'],
      [{ type: "order-parts", parts: ["b", "a"] }, '--order-parts "b,a"'],
      [{ type: "remove-part", part: "extra" }, "--remove-part extra"],
      [{ type: "block-site", site: "www.example.org" }, "--block-site www.example.org"],
      [{ type: "allow-site", site: "www.example.org" }, "--allow-site www.example.org"],
      [
        { type: "add-page", topic: "soil", url: "https://www.example.org/a?b=$c" },
        '--add-page "soil=https://www.example.org/a?b=\\$c"',
      ],
      [
        { type: "remove-page", topic: "soil", url: "https://www.example.org/a" },
        '--remove-page "soil=https://www.example.org/a"',
      ],
    ] as const
  ).map(
    ([edit, flags]) => ["plan-edit", { edits: [edit] }, `rig plan edit paper ${flags}`] as const,
  ),
] as const)("describes the CLI form of %s", (op, args, command) => {
  expect(cliCommand("paper", op, args)).toBe(command);
});

it("links a grade job to the attempt it graded", async () => {
  serveJob({
    [apiRoute]: jobFixture({
      op: "grade",
      rigUuid: "00000000-0000-4000-8000-000000000001",
      args: { scenario: "sc-one", submission: 7, round: 1 },
    }),
  });
  renderShell(route);
  expect(await screen.findByRole("heading", { name: "Check answer" })).toBeTruthy();
  expect(screen.getByText(/Checked for sc-one/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Open attempt" }).getAttribute("href")).toBe(
    "/courses/00000000-0000-4000-8000-000000000001/challenges/sc-one?attempt=7",
  );
});

describe("a build", () => {
  const one = "01ARZ3NDEKTSV4RRFFQ69G5FB1";
  const two = "01ARZ3NDEKTSV4RRFFQ69G5FB2";
  const part = (partId: string, overrides: Partial<Job> = {}) =>
    jobFixture({
      id: partId,
      op: "author",
      parentJobId: id,
      args: { phase: "phase-one" },
      ...overrides,
    });
  /** Newest first, as the server lists them. */
  const parts = [part(two, { status: "running" }), part(one, { decision: "pending" })];
  const serve = (job: Job, routes: Record<string, unknown> = {}) =>
    serveJob({
      [apiRoute]: job,
      "/api/jobs": parts,
      [`/api/rigs/${rig.uuid}`]: detail,
      ...routes,
    });
  const summary = { ...build, id };

  it("shows its state, its parts in order and the work of the running part", async () => {
    mock.events = [];
    mock.child = { job: part(two), events: [{ ...taskEvent, jobId: two }] };
    serve(jobFixture({ op: "build", status: "running", build: summary }));
    renderShell(route);
    expect(await screen.findByText("Writing your course")).toBeTruthy();
    expect(document.querySelector('[data-pattern="job-status"]')).toBeNull();
    expect(screen.queryByRole("link", { name: "Open task" })).toBeNull();
    const list = within(await screen.findByRole("list", { name: "Stages" }));
    const rows = () =>
      [...document.querySelectorAll('[aria-label="Stages"] > li')].map(
        (row) => row.querySelector("summary")?.textContent,
      );
    await waitFor(() => expect(rows()).toEqual(["First phase Done", "First phase In progress"]));
    // The stage that runs is open and shows its lessons.
    expect(await list.findByText("topic")).toBeTruthy();
    // Nothing can be kept or undone while it runs.
    expect(list.queryByRole("button")).toBeNull();
  });

  it("shows the build's state when there is nothing left to do", async () => {
    serve(
      jobFixture({ op: "build", build: { ...summary, state: "finished", reason: "complete" } }),
    );
    renderShell(route);
    expect(await screen.findByText("Finished")).toBeTruthy();
    expect(document.querySelector('[data-pattern="build-status"]')).toBeNull();
  });

  const decided = (op: string) =>
    jobFixture({
      op,
      decision: "pending",
      ...(op === "build"
        ? { build: { ...summary, state: "finished", reason: "complete" } as const }
        : {}),
    });

  it.each([
    ["build", "Undo this build", "Undo this build?", "Undo this build"],
    ["revise", "Undo", "Undo these changes?", "Confirm undo"],
  ])("undoes a whole %s after a question", async (op, undo, title, confirm) => {
    const revert = "01ARZ3NDEKTSV4RRFFQ69G5FB9";
    const request = serve(decided(op), {
      [`POST ${apiRoute}/revert`]: jobFixture({ id: revert, op: "revert", status: "running" }),
      [`/api/jobs/${revert}`]: jobFixture({ id: revert, op: "revert", status: "running" }),
    });
    renderShell(route);
    const list = within(await screen.findByRole("region", { name: "Stages" }));
    await screen.findByRole("list", { name: "Stages" });
    fireEvent.click(await list.findByRole("button", { name: undo }));
    const dialog = within(await screen.findByRole("dialog", { name: title }));
    expect(dialog.getByText(/^This removes everything this/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: confirm }));
    expect(await screen.findByText("Undoing changes…")).toBeTruthy();
    // Each part has its own changes; the whole build loads none.
    expect(request.mock.calls.some(([url]) => url.pathname.endsWith("/changes"))).toBe(false);
  });

  it("keeps a whole build", async () => {
    const request = serve(decided("build"), {
      [`POST ${apiRoute}/ack`]: { ...decided("build"), decision: "kept" },
    });
    renderShell(route);
    fireEvent.click(await screen.findByRole("button", { name: "Keep everything" }));
    expect(await screen.findByText("Changes kept")).toBeTruthy();
    expect(request.mock.calls.some(([url]) => url.pathname.endsWith("/ack"))).toBe(true);
  });

  it("opens a stage from its own address, with its lessons, files and Undo", async () => {
    const sha = "a".repeat(40);
    const stage = part(one, {
      decision: "pending",
      commits: [{ sha, scope: "node:first-topic/L0", committedAt: 10 }],
      startedAt: 0,
      endedAt: 185_000,
    });
    const event = (seq: number, at: string, data: object) =>
      jobLogEventSchema.parse({ v: 1, jobId: one, seq, at, taskId: "a", ...data });
    const [start, end] = ["2026-12-16T00:00:00.000Z", "2026-12-16T00:01:30.000Z"];
    mock.logs.set(one, [
      event(0, start, { type: "task_start", scope: "node:first-topic/L0", attempt: 1 }),
      event(1, start, { type: "retry", attempt: 1, reason: "gates" }),
      event(2, start, { type: "task_start", scope: "node:first-topic/L0", attempt: 2 }),
      event(3, end, {
        type: "commit",
        sha,
        scope: "node:first-topic/L0",
        committedAt: end,
        paths: ["nodes/first-topic/L0.md"],
      }),
      event(4, end, { type: "task_end", status: "succeeded", attempts: 2 }),
    ]);
    const request = serve(
      jobFixture({ op: "build", build: { ...summary, state: "finished", reason: "complete" } }),
      { [`/api/jobs/${one}`]: stage, "/api/jobs": [stage] },
    );
    const { router } = renderShell(`/activity/${one}`);
    await waitFor(() => expect(router.state.location.pathname).toBe(route));
    expect(router.state.location.search).toBe(`?step=${one}`);
    const lesson = await screen.findByText("First topic (Start)");
    expect(lesson.closest("summary")?.textContent).toBe(
      "First topic (Start) Done 1m 30s · 2 tries",
    );
    expect(screen.getByRole("link", { name: "Open lesson" }).getAttribute("href")).toBe(
      `/courses/${rig.uuid}/topics/first-topic/0`,
    );
    expect(screen.getByTestId("times").textContent).toBe("3m 05s of work");
    expect(screen.getByRole("button", { name: "Undo this stage" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep this stage" })).toBeTruthy();
    // The files of a stage are read only when they are asked for.
    expect(request.mock.calls.some(([url]) => url.pathname.endsWith("/changes"))).toBe(false);
    // Closing the stage takes it out of the address.
    fireEvent.click(screen.getByText("First phase"));
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });

  it("says when the record of a stage can't be read, and tries again", async () => {
    mock.logs.set(one, new Error("private"));
    serve(
      jobFixture({ op: "build", build: { ...summary, state: "finished", reason: "complete" } }),
      { "/api/jobs": [part(one)] },
    );
    renderShell(`${route}?step=${one}`);
    expect(await screen.findByText("The record of this stage couldn't be read.")).toBeTruthy();
    expect(main()).not.toContain("private");
    mock.logs.set(one, [{ ...taskEvent, jobId: one }]);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    // Its log broke off, so the lesson is shown as stopped.
    expect((await screen.findByText("topic")).closest("li")?.textContent).toBe("topic Stopped");
  });

  it("lists the stages that are still to come while it runs", async () => {
    const planned = (partId: string, title: string, state: string) => ({
      id: partId,
      title,
      index: 1,
      of: 3,
      op: "author",
      unit: "lesson",
      done: 0,
      total: 2,
      state,
    });
    const totals = { lessons: { done: 0, total: 4 }, challenges: { done: 0, total: 0 } };
    mock.events = [
      jobLogEventSchema.parse({
        v: 1,
        seq: 0,
        jobId: id,
        at: taskEvent.at,
        type: "build_plan",
        parts: [
          planned("earlier", "Earlier phase", "done"),
          planned("phase-one", "First phase", "pending"),
          planned("later", "Later phase", "waiting"),
        ],
        totals,
      }),
    ];
    serve(jobFixture({ op: "build", status: "running", build: summary }), {
      "/api/jobs": [part(two, { status: "running" })],
    });
    renderShell(route);
    await screen.findByText("Later phase");
    expect(screen.getByText("Later phase").closest("li")?.textContent).toBe("Later phase Waiting");
    expect(screen.getAllByText("First phase")).toHaveLength(1);
    expect(screen.queryByText("Earlier phase")).toBeNull();
  });

  it("still shows a stage whose build is gone", async () => {
    serveJob({ [`/api/jobs/${one}`]: part(one) });
    const { router } = renderShell(`/activity/${one}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Go deeper" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/activity/${one}`);
  });
});

describe("the page", () => {
  it("names the way back: the course, or Home without one", async () => {
    serveJob({ [apiRoute]: jobFixture(), [`/api/rigs/${rig.uuid}`]: detail });
    const { unmount } = renderShell(route);
    const back = await screen.findByRole("link", { name: `Back to ${rig.title}` });
    expect(back.getAttribute("href")).toBe(`/courses/${rig.uuid}`);
    unmount();
    serveJob({ [apiRoute]: jobFixture({ rigUuid: null, rigId: null }) });
    renderShell(route);
    expect((await screen.findByRole("link", { name: "Back to Home" })).getAttribute("href")).toBe(
      "/",
    );
  });

  const log = (...events: object[]) =>
    events.map((event, seq) =>
      jobLogEventSchema.parse({ v: 1, jobId: id, at: taskEvent.at, seq, ...event }),
    );
  const start = {
    type: "job_start",
    op: "author",
    opVersion: "1",
    origin: "cli",
    rig: { path: "paper" },
    args: {},
    agent: { adapter: "some-agent", version: "2.1.0" },
    model: "asked-for",
    concurrency: 3,
    maxBudgetUsd: 1,
  };
  const startedWith = (model: string, attempt = 1) => ({
    type: "agent_started",
    taskId: "topic",
    attempt,
    model,
  });
  const facts = () =>
    Object.fromEntries(
      [...document.querySelectorAll("dl > div")].map((row) => [
        row.querySelector("dt")?.textContent,
        row.querySelector("dd")?.textContent,
      ]),
    );

  it.each([
    [[startedWith("model-one"), startedWith("model-one", 2)], "model-one"],
    [[startedWith("model-one"), startedWith("model-two", 2)], "model-one, model-two"],
    // What was asked for isn't what was used.
    [[], "Not recorded"],
  ])("says how the task ran (%#)", async (started, model) => {
    mock.events = log(start, ...started);
    serveJob({ [apiRoute]: jobFixture({ op: "author" }) });
    renderShell(route);
    await openSection("How this runs");
    expect(facts()).toMatchObject({
      Agent: "Some Agent 2.1.0",
      Model: model,
      Thinking: "Agent's default",
      "Lessons at once": "3",
      "Started from": "The app",
    });
    // The default limit isn't the learner's, and no cost is shown.
    expect(main()).not.toContain("$");
  });

  it.each([
    [{ maxTotalUsd: 20 }, "Your spending limit", "$20.00"],
    [{ flags: { maxTotalUsd: 5 } }, "Your spending limit", "$5.00"],
    [{ flags: { maxBudgetUsd: 2 } }, "Your spending limit for each lesson", "$2.00"],
  ])("shows a limit the learner set: %j", async (args, label, value) => {
    mock.events = log(start);
    serveJob({ [apiRoute]: jobFixture({ op: "author", args }) });
    renderShell(route);
    await openSection("How this runs");
    expect(facts()[label]).toBe(value);
  });

  it("names no agent for a task that used none", async () => {
    mock.events = log({ ...start, agent: undefined });
    serveJob({ [apiRoute]: jobFixture() });
    renderShell(route);
    await openSection("How this runs");
    expect(Object.keys(facts())).toEqual(["Started", "Started from"]);
  });

  it("opens the terminal when a task waits for an answer", async () => {
    serveJob({ [apiRoute]: jobFixture({ status: "running" }) });
    renderShell(route);
    await screen.findByRole("heading", { level: 1, name: "Mark as checked" });
    expect(screen.queryByText("Terminal mock")).toBeNull();
    // Other output doesn't open it.
    act(() => mock.callbacks?.onOutput("Looking for the agent (y/N is no question here)\r\n"));
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => mock.callbacks?.onOutput("Make this folder a repository? \x1b[2m(y/N)\x1b[22m "));
    expect(await screen.findByText("Terminal mock")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("waiting for an answer");
    act(() => mock.callbacks?.onOutput("y\r\n"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens the only step, and says in plain words why it failed", async () => {
    mock.events = log(
      { type: "task_start", taskId: "topic", scope: "node:first-topic/L0", attempt: 1 },
      {
        type: "gate_result",
        taskId: "topic",
        attempt: 1,
        ok: false,
        errors: 1,
        warnings: 0,
        diagnostics: [
          { code: "broken", severity: "error", message: "Raw text", file: "L0.md", field: "body" },
        ],
      },
      {
        type: "task_end",
        taskId: "topic",
        status: "failed",
        error: { code: "gates", message: "Raw reason" },
      },
    );
    serveJob({
      [apiRoute]: jobFixture({ op: "author", status: "failed", exitCode: 1 }),
      [`/api/rigs/${rig.uuid}`]: detail,
    });
    renderShell(route);
    const step = (await screen.findByText("First topic (Start)")).closest("details");
    expect(step?.open).toBe(true);
    expect(screen.getAllByText("It didn't pass the checks, so nothing was saved.")).toHaveLength(2);
    // The raw text waits in a closed section.
    expect(screen.getByText(/Raw reason/).closest("details")?.open).toBe(false);
    expect(screen.queryByRole("link", { name: "Open lesson" })).toBeNull();
  });

  it.each([
    ["review", "node:first-topic", "First topic"],
    ["research", "track:track-one", "First track"],
    ["plan-edit", "rig", "Change the plan"],
    ["grade", "scenario:sc-one/round:1", "Check answer"],
    ["revert", `job:${id}`, "Undo"],
    ["author", "node:gone/L0", "gone/L0"],
  ])("names a step of %s", async (op, scope, label) => {
    mock.events = log({ type: "task_start", taskId: "topic", scope, attempt: 1 });
    serveJob({ [apiRoute]: jobFixture({ op }), [`/api/rigs/${rig.uuid}`]: detail });
    renderShell(route);
    await screen.findByRole("list", { name: "Steps" });
    expect(await steps().findByText(label)).toBeTruthy();
  });

  it.each([...JOB_OPS, "grade"])("has a page for %s", async (op) => {
    serveJob({
      [apiRoute]: jobFixture({ op, status: "failed", exitCode: 1 }),
      "/api/jobs": [],
      [`/api/rigs/${rig.uuid}`]: detail,
    });
    renderShell(route);
    expect(await screen.findByRole("heading", { level: 1, name: opLabel(op) })).toBeTruthy();
    expect(opLabel(op)).not.toBe(op);
    expect(screen.getByRole("link", { name: /^Back to/ })).toBeTruthy();
    expect(screen.getByText("How this runs")).toBeTruthy();
    expect(screen.getByText("Technical details")).toBeTruthy();
  });

  it("moves the focus to the title at the end, unless something else has it", async () => {
    const running = jobFixture({ status: "running" });
    const served: Record<string, unknown> = { [apiRoute]: running };
    serveJob(served);
    renderShell(route);
    const title = await screen.findByRole("heading", { level: 1, name: "Mark as checked" });
    served[apiRoute] = jobFixture();
    await waitFor(() => expect(document.activeElement).toBe(title), { timeout: 3000 });
  });
});
