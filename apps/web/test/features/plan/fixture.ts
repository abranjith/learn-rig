import type { CoursePlan, CourseUpdate, Job, PlanResponse, UpdateTopic } from "@learn-rig/contract";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { build, detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { jobFixture } from "../jobs/fixtures.js";

type Chapter = CoursePlan["chapters"][number];
type Topic = Chapter["topics"][number];
type Source = Topic["sources"][number];
type Part = CoursePlan["parts"][number];

export const web = (id: string, extra: Partial<Source> = {}): Source => ({
  id,
  via: { type: "web", tool: "web", url: `https://docs.example.org/${id}` },
  title: `Page ${id}`,
  mediaType: "text/html",
  why: "It explains the basics.",
  openedAt: "2026-12-23T10:15:00Z",
  chars: 6000,
  ...extra,
});
export const topic = (id: string, extra: Partial<Topic> = {}): Topic => ({
  id,
  title: `Topic ${id}`,
  role: "concept",
  depths: ["L0"],
  written: false,
  sources: [web(`${id}-a`), web(`${id}-b`)],
  requests: [],
  ...extra,
});
export const chapter = (id: string, topics: Topic[], extra: Partial<Chapter> = {}): Chapter => ({
  id,
  title: `Chapter ${id}`,
  depths: ["L0", "L1"],
  topics,
  ...extra,
});
export const part = (id: string, extra: Partial<Part> = {}): Part => ({
  id,
  title: `Part ${id}`,
  op: "author",
  unit: "lesson",
  state: "pending",
  started: false,
  lessons: 4,
  done: 0,
  ...extra,
});
export const site = (
  name: string,
  extra: Partial<CoursePlan["siteAccess"][number]> = {},
): CoursePlan["siteAccess"][number] => ({
  site: name,
  state: "planned",
  topics: 2,
  citedBy: [],
  ...extra,
});

/** A researched draft with two chapters. */
export const plan: CoursePlan = {
  id: rig.id,
  uuid: rig.uuid,
  title: rig.title,
  status: "proposed",
  researched: true,
  levels: [
    { id: "L0", label: "Start" },
    { id: "L1", label: "Explore" },
  ],
  size: { chapters: 2, topics: 6, parts: 2, lessons: 7 },
  attention: [],
  referencesShort: false,
  chapters: [
    chapter("one", [
      topic("intro", { role: "overview" }),
      topic("soil", { summary: "What plants stand in.", depths: ["L0", "L1"] }),
      topic("water"),
      topic("trial", { role: "boss", depths: [], sources: [] }),
    ]),
    chapter("two", [topic("light"), topic("air")], { depths: ["L0"] }),
  ],
  leftOut: [],
  references: [],
  questions: [],
  avoid: [],
  sites: [],
  siteAccess: [site("docs.example.org")],
  webAccess: "live",
  openRequests: [],
  approval: { withoutSource: [], unusableSites: [] },
  parts: [part("first"), part("second", { lessons: 3 })],
  pendingChangeSet: false,
};

type Overrides = Partial<Omit<PlanResponse, "plan">> & { plan?: Partial<CoursePlan> };
export const response = ({ plan: changed, ...rest }: Overrides = {}): PlanResponse => ({
  rig: { uuid: rig.uuid, id: rig.id, title: rig.title },
  plan: { ...plan, ...changed },
  openWeb: { private: false, names: [] },
  siteRequests: [],
  pendingChanges: [],
  update: null,
  needsGitConsent: false,
  build: null,
  ...rest,
});
export const approved: Partial<CoursePlan> = {
  status: "approved",
  siteAccess: [site("docs.example.org", { state: "approved" })],
};
export { build };

export const change = (id: string, extra: Partial<UpdateTopic> = {}): UpdateTopic => ({
  id,
  title: `Topic ${id}`,
  role: "concept",
  status: "new",
  levels: ["L0"],
  requires: [],
  planned: [web(`${id}-a`), web(`${id}-b`)],
  ...extra,
});
/** A new chapter, and changes to a chapter that the course has. */
export const update: CourseUpdate = {
  note: "Add a chapter on testing.",
  chapters: [
    {
      id: "testing",
      title: "Chapter testing",
      summary: "Find out what your soil needs.",
      status: "new",
      reordered: false,
      deeper: [],
      topics: [
        change("why", { role: "overview" }),
        change("kits", { summary: "What a kit measures." }),
        change("labs"),
        change("check", { role: "boss", levels: [], planned: [] }),
      ],
    },
    {
      id: "one",
      title: "Chapter one",
      status: "changed",
      reordered: true,
      deeper: ["L1"],
      topics: [
        change("soil", { status: "deeper", levels: ["L1"] }),
        change("rain", { status: "renamed", from: "Topic water", levels: [], planned: [] }),
        change("light", { status: "moved", from: "Chapter two", levels: [], planned: [] }),
        change("air", {
          status: "changed",
          levels: [],
          planned: [],
          requires: ["Topic soil", "Topic light"],
        }),
        change("trial", { role: "boss", status: "removed", levels: [], planned: [] }),
      ],
    },
  ],
  attention: [],
  leftOut: [{ title: "Lab chemistry", why: "Too detailed for this goal." }],
  sites: [{ host: "tests.example.org", topics: 2 }],
  parts: [
    {
      id: "p1",
      title: "Start: Chapter testing",
      op: "author",
      unit: "lesson",
      level: "L0",
      chapters: ["Chapter testing"],
      total: 3,
    },
  ],
  size: { chapters: 1, topics: 4, lessons: 4, challenges: 1 },
  openWebChange: false,
  problems: [],
};

export const ids = {
  edit: "01ARZ3NDEKTSV4RRFFQ69G5FC1",
  undo: "01ARZ3NDEKTSV4RRFFQ69G5FC2",
};
export const planUrl = `/courses/${rig.uuid}/plan`;

/**
 * Opens the plan page against a server that answers with `state.plan` and `state.jobs`, both of
 * which a test can change while the page is open.
 */
export function openPlan(
  first: PlanResponse,
  {
    path = planUrl,
    course = detail,
    jobs = {},
    start,
    newest = [],
  }: {
    path?: string;
    course?: unknown;
    jobs?: Record<string, Job>;
    /** Answers a request to start or undo a task. */
    start?: (path: string, body: unknown) => Response;
    /** The course's newest build job. */
    newest?: readonly Job[];
  } = {},
) {
  const state = { plan: first, jobs, planStatus: 200 };
  const fetcher = fakeApi(
    ({ pathname }, init) => {
      if (init.method === "POST") {
        const answer = start?.(pathname, JSON.parse(String(init.body)));
        return answer ?? new Response(null, { status: 500 });
      }
      if (pathname === "/api/settings") return Response.json(settings);
      if (pathname.endsWith("/plan"))
        return state.planStatus === 200
          ? Response.json(state.plan)
          : new Response(null, { status: state.planStatus });
      const id = pathname.match(/^\/api\/jobs\/([^/]+)$/)?.[1];
      if (id) {
        const job = state.jobs[id];
        return job
          ? Response.json(job)
          : Response.json({ error: { code: "not_found", message: "x" } }, { status: 404 });
      }
      if (pathname === "/api/jobs") return Response.json([]);
      return Response.json(course);
    },
    { jobs: () => newest },
  );
  const view = renderShell(path);
  return {
    ...view,
    state,
    sent: () =>
      fetcher.mock.calls
        .filter(([, init]) => init.method === "POST")
        .map(([url, init]) => [url.pathname, JSON.parse(String(init.body))]),
  };
}

/** Opens the plan with a server that starts `job` for the next request and can end it. */
export function openWithTask(first: PlanResponse, job: Partial<Job>, options = {}) {
  const running = jobFixture({
    id: ids.edit,
    op: "plan-edit",
    status: "running",
    exitCode: null,
    endedAt: null,
    ...job,
  });
  const view = openPlan(first, {
    start: (path) => {
      if (path.endsWith("/revert")) {
        const undo = { ...running, id: ids.undo, op: "revert", args: {} };
        view.state.jobs = { ...view.state.jobs, [ids.undo]: undo };
        return Response.json(undo, { status: 202 });
      }
      view.state.jobs = { ...view.state.jobs, [running.id]: running };
      return Response.json(running, { status: 202 });
    },
    ...options,
  });
  return {
    ...view,
    end(status: Job["status"], next?: PlanResponse, extra: Partial<Job> = {}, id = running.id) {
      if (next) view.state.plan = next;
      const now = view.state.jobs[id] ?? running;
      view.state.jobs = {
        ...view.state.jobs,
        [id]: { ...now, status, exitCode: status === "succeeded" ? 0 : 1, endedAt: 30, ...extra },
      };
    },
  };
}

export const heading = () => screen.findByRole("heading", { level: 1, name: /^Plan for/ });
export const button = (name: string | RegExp) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
/** Opens a menu as a keyboard does, and chooses an item. */
export async function choose(menu: string, item: string) {
  const trigger = await screen.findByRole("button", { name: menu, hidden: true });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}
export async function menuItems(menu: string) {
  const trigger = await screen.findByRole("button", { name: menu, hidden: true });
  fireEvent.keyDown(trigger, { key: "Enter" });
  await screen.findAllByRole("menuitem");
  const names = screen.getAllByRole("menuitem").map(({ textContent }) => textContent);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  await waitFor(() => {
    if (screen.queryByRole("menu")) throw new Error("the menu is still open");
  });
  return names;
}
/** The page's status line. */
export const status = () =>
  screen
    .getAllByRole("status")
    .map(({ textContent }) => textContent)
    .join("\n");

/** Stands in for the live updates of a task; `events` are in its snapshot. */
export function fakeSocket(events: (job: string) => readonly object[], job: () => Job) {
  class Socket extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    constructor(url: URL) {
      super();
      queueMicrotask(() => {
        const id = String(url).split("/").at(-1) ?? "";
        this.dispatchEvent(new Event("open"));
        this.dispatchEvent(
          new MessageEvent("message", {
            data: JSON.stringify({
              type: "snapshot",
              job: job(),
              events: events(id),
              output: "",
              truncated: false,
            }),
          }),
        );
        this.dispatchEvent(new CloseEvent("close", { code: 1000 }));
      });
    }
    send() {}
    close() {}
  }
  vi.stubGlobal("WebSocket", Socket);
}
