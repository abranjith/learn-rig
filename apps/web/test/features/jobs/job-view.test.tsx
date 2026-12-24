import { type Job, type JobLogEvent, jobLogEventSchema } from "@learn-rig/contract";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cliCommand } from "../../../src/features/jobs/describe.js";
import { build, detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { id, jobFixture } from "./fixtures.js";

const mock = vi.hoisted(() => ({
  callbacks: undefined as { onReset(): void; onOutput(data: string): void } | undefined,
  events: [] as JobLogEvent[],
  child: undefined as { job: Job; events: JobLogEvent[] } | undefined,
  input: vi.fn(),
}));
vi.mock("../../../src/features/jobs/stream.js", () => ({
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
});
it("renders a running terminal, switches to plain text and cancels", async () => {
  mock.events = [taskEvent];
  const request = serveJob({
    [apiRoute]: jobFixture({ status: "running" }),
    [`POST ${apiRoute}/cancel`]: jobFixture({ status: "cancelled" }),
  });
  renderShell(route);
  const terminal = await screen.findByRole("region", { name: "Output from the command line" });
  expect(terminal.dataset.enabled).toBe("true");
  expect(within(screen.getByRole("region", { name: "Progress" })).getByText("topic")).toBeTruthy();
  act(() => mock.callbacks?.onOutput("\x1b[31mReviewing\x1b[0m"));
  fireEvent.click(screen.getByRole("switch", { name: "Show as text" }));
  expect(screen.getByRole("region", { name: "Output from the command line" }).textContent).toBe(
    "Reviewing",
  );
  fireEvent.click(screen.getByRole("button", { name: "Stop task" }));
  expect(await screen.findByText("Cancelled")).toBeTruthy();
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
  expect(
    within(screen.getByRole("region", { name: "Progress" })).getByText("First topic (Start)"),
  ).toBeTruthy();
  unmount();
  served[apiRoute] = jobFixture({ status: "succeeded" });
  renderShell(route);
  expect(await screen.findByText("Succeeded")).toBeTruthy();
  expect(screen.queryByTestId("now-line")).toBeNull();
});

it.each([
  ["succeeded", "Succeeded"],
  ["failed", "Check that Git"],
  ["cancelled", "Cancelled"],
  ["interrupted", "The task stopped without finishing"],
] as const)("renders %s status and CLI guidance", async (status, message) => {
  serveJob({ [apiRoute]: jobFixture({ status, exitCode: status === "failed" ? 3 : null }) });
  renderShell(route);
  expect(await screen.findByText(new RegExp(message))).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Stop task" })).toBeNull();
  if (status === "failed") expect(screen.getByText(`rig review ${rig.id}`)).toBeTruthy();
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
  });
  renderShell(route);
  expect(await screen.findByText(/output was not recorded/)).toBeTruthy();
  expect(screen.getByText("topic")).toBeTruthy();
  expect(screen.getByRole("link", { name: original }).getAttribute("href")).toBe(
    `/activity/${original}`,
  );
  expect(screen.getByRole("link", { name: revert }).getAttribute("href")).toBe(
    `/activity/${revert}`,
  );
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
  expect(await screen.findByRole("heading", { name: "Task: Check answer" })).toBeTruthy();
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
    const list = within(await screen.findByRole("region", { name: "Parts" }));
    const rows = list.getAllByRole("listitem");
    await waitFor(() =>
      expect(rows.map((row) => row.textContent)).toEqual([
        "First phaseSucceededPending",
        "First phaseRunning—",
      ]),
    );
    expect(list.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      `/activity/${one}`,
      `/activity/${two}`,
    ]);
    expect(
      within(screen.getByRole("region", { name: "Progress" })).getByText("topic"),
    ).toBeTruthy();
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
    const list = within(await screen.findByRole("region", { name: "Parts" }));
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

  it("links a part back to its build", async () => {
    serveJob({
      [`/api/jobs/${one}`]: part(one),
      [apiRoute]: jobFixture({ op: "build", build: summary }),
    });
    renderShell(`/activity/${one}`);
    const link = await screen.findByRole("link", { name: "Build the course" });
    expect(link.getAttribute("href")).toBe(route);
    expect(link.parentElement?.textContent).toBe("Part of Build the course");
  });
});

it("links a creation to its progress, and names it by the short name", async () => {
  serveJob({
    [apiRoute]: jobFixture({
      op: "new",
      status: "failed",
      exitCode: 3,
      rigUuid: null,
      rigId: null,
      args: { id: "green-tea" },
    }),
  });
  renderShell(route);
  const link = await screen.findByRole("link", { name: "See progress" });
  expect(link.getAttribute("href")).toBe(`/create-course/${id}`);
  expect(screen.getByText("rig new green-tea")).toBeTruthy();
});
