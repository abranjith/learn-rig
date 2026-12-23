import { type JobLogEvent, jobLogEventSchema } from "@learn-rig/contract";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { cliCommand } from "../../../src/features/jobs/describe.js";
import { fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { id, jobFixture } from "./fixtures.js";

const mock = vi.hoisted(() => ({
  callbacks: undefined as { onReset(): void; onOutput(data: string): void } | undefined,
  events: [] as JobLogEvent[],
  input: vi.fn(),
}));
vi.mock("../../../src/features/jobs/stream.js", () => ({
  useJobStream: (_id: string, callbacks: typeof mock.callbacks) => {
    mock.callbacks = callbacks;
    return {
      events: mock.events,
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
  expect(
    within(screen.getByRole("region", { name: "Progress" })).getByText("Part · topic"),
  ).toBeTruthy();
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
  expect(screen.getByText("Part · topic")).toBeTruthy();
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
