import type { Job, JobLogEvent } from "@learn-rig/contract";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCopy } from "../../../src/copy/create.js";
import { fallback } from "../../../src/copy/errors.js";
import { detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import {
  child,
  childId,
  creation,
  creationId,
  log,
  plan,
  problem,
  saved,
  start,
  taskEnd,
  taskStart,
} from "./fixture.js";

const mock = vi.hoisted(() => ({
  child: undefined as { job: Job; events: JobLogEvent[] } | undefined,
  logs: new Map<string, readonly JobLogEvent[]>(),
  error: undefined as Error | undefined,
}));
vi.mock("../../../src/features/jobs/stream.js", () => ({
  readJobEvents: async (id: string) => mock.logs.get(id) ?? [],
  useJobStream: () => ({
    events: [],
    child: mock.child,
    connection: "open",
    lastError: mock.error,
    truncated: false,
    send() {},
    resize() {},
  }),
}));

let job: Job;
let children: Job[];
beforeEach(() => {
  mock.child = undefined;
  mock.logs = new Map();
  mock.error = undefined;
  children = [];
});
const route = `/activity/${creationId}`;
function show(first: Job, routes: Record<string, (init: RequestInit) => Response> = {}) {
  job = first;
  const requests = fakeApi((url, init) => {
    const custom = routes[`${init.method ?? "GET"} ${url.pathname}`];
    if (custom) return custom(init);
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === `/api/jobs/${creationId}`) return Response.json(job);
    if (url.searchParams.has("parent")) return Response.json(children.toReversed());
    if (url.pathname === "/api/rigs") return Response.json({ rigs: [rig], unreadable: [] });
    if (url.pathname === `/api/rigs/${rig.uuid}`) return Response.json(detail);
    return new Response(null, { status: 404 });
  });
  return { requests, ...renderShell(route) };
}
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const main = () => document.querySelector("main")?.textContent ?? "";
const stages = () =>
  within(screen.getByRole("list", { name: "Research" }))
    .getAllByRole("listitem")
    .map((item) => item.textContent);
const failed = { status: "failed", exitCode: 1 } as const;
const chapterLog = log(
  childId(2),
  start("research"),
  plan("track-one", "other"),
  taskStart("track-one"),
  taskEnd("track-one"),
  taskStart("other"),
  taskEnd("other", "gates"),
);

describe("while it runs", () => {
  it("shows the stages, one calm line and a way to leave", async () => {
    children = [child(1), child(2, { status: "running" })];
    mock.child = {
      job: child(2, { status: "running" }),
      events: log(
        childId(2),
        start("research"),
        plan("track-one", "other"),
        taskStart("track-one"),
      ),
    };
    show(saved());
    await heading(`Creating ${rig.title}`);
    await waitFor(() =>
      expect(stages()).toEqual([
        "Plan the topics Done",
        "Find sources for each topic In progress 0 of 2 chapters",
      ]),
    );
    const status = within(screen.getByRole("main")).getAllByRole("status");
    expect(status).toHaveLength(1);
    // The line changes at most every two seconds.
    await waitFor(() => expect(status[0]?.textContent).toBe("Writing First track"), {
      timeout: 4000,
    });
    expect(main()).toContain("You can leave this page.");
    expect(screen.getByRole("link", { name: `Back to ${rig.title}` }).getAttribute("href")).toBe(
      `/courses/${rig.uuid}`,
    );
  });

  it("uses the short name and plain words before there is a course", async () => {
    mock.child = {
      job: child(1, { status: "running" }),
      events: log(childId(1), start("new"), taskStart("design", 1, "rig")),
    };
    show(creation());
    await heading("Creating brewing-green-tea");
    expect(within(screen.getByRole("main")).getByRole("status").textContent).toBe(
      "Writing your plan",
    );
  });

  it("stops once, then shows what is left", async () => {
    sessionStorage.setItem(
      "learn-rig.new-course-draft",
      JSON.stringify({ topic: "Tea", sentAs: "brewing-green-tea" }),
    );
    const { requests } = show(creation(), {
      [`POST /api/jobs/${creationId}/cancel`]: () => Response.json(job),
    });
    const stop = await screen.findByRole<HTMLButtonElement>("button", { name: "Stop research" });
    fireEvent.click(stop);
    await waitFor(() => expect(stop.disabled).toBe(true));
    expect(requests.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
    job = creation({ status: "cancelled" });
    const title = await heading("Research stopped");
    expect(main()).toContain("No course was created. Your answers are still in the form.");
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(screen.getByRole("link", { name: "Back to the form" }).getAttribute("href")).toBe(
      "/create-course",
    );
  });

  it("explains a task that isn't running any more", async () => {
    show(creation(), {
      [`POST /api/jobs/${creationId}/cancel`]: () =>
        Response.json({ error: { code: "not_running", message: "private" } }, { status: 409 }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Stop research" }));
    expect(await screen.findByText(/This task isn't running in the app any more/)).toBeTruthy();
  });
});

describe("the one page of a task", () => {
  it("has the old address of a creation", async () => {
    show(saved());
    const { router } = renderShell(`/create-course/${creationId}`);
    await waitFor(() => expect(router.state.location.pathname).toBe(route));
    expect(
      (await screen.findAllByRole("heading", { name: `Creating ${rig.title}` }))[0],
    ).toBeTruthy();
  });

  it("opens a finished stage to show its chapters, and keeps that in the address", async () => {
    children = [child(1), child(2, failed)];
    mock.logs.set(childId(2), chapterLog);
    const { router } = show(saved(failed));
    await heading("1 chapter needs sources");
    fireEvent.click(screen.getByText("Find sources for each topic"));
    const chapters = within(await screen.findByRole("list", { name: "Steps" }));
    expect(chapters.getByText("First track")).toBeTruthy();
    fireEvent.click(chapters.getByText("other"));
    expect(
      await chapters.findByText("It didn't pass the checks, so nothing was saved."),
    ).toBeTruthy();
    expect(router.state.location.search).toBe(`?step=${childId(2)}`);
  });
});

describe("when the plan is ready", () => {
  it("goes there once from a page that saw it run, and clears the draft", async () => {
    sessionStorage.setItem(
      "learn-rig.new-course-draft",
      JSON.stringify({ topic: "Tea", sentAs: "brewing-green-tea" }),
    );
    const { router } = show(saved());
    await heading(`Creating ${rig.title}`);
    await waitFor(() => expect(sessionStorage.getItem("learn-rig.new-course-draft")).toBeNull());
    job = saved({ status: "succeeded", exitCode: 0 });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/courses/${rig.uuid}/plan`), {
      timeout: 3000,
    });
    expect(router.state.historyAction).toBe("REPLACE");
    expect((await screen.findAllByText("Your plan is ready."))[0]).toBeTruthy();
  });

  it("stays when it was ready before, and keeps another course's draft", async () => {
    const draft = JSON.stringify({ topic: "Coffee" });
    sessionStorage.setItem("learn-rig.new-course-draft", draft);
    const { router } = show(saved({ status: "succeeded", exitCode: 0 }));
    await heading("Your plan is ready");
    expect(main()).toContain("Check it, change what you like, then approve it.");
    expect(screen.getByRole("link", { name: "Open the plan" }).getAttribute("href")).toBe(
      `/courses/${rig.uuid}/plan`,
    );
    await act(async () => {});
    expect(router.state.location.pathname).toBe(route);
    expect(sessionStorage.getItem("learn-rig.new-course-draft")).toBe(draft);
  });
});

describe("when something went wrong", () => {
  it("asks for the names before retrying a private chapter", async () => {
    children = [child(1), child(2, failed)];
    mock.logs.set(childId(2), chapterLog);
    const { requests } = show(saved({ ...failed, args: { sources: ["notes"] } }), {
      [`POST /api/rigs/${rig.uuid}/open-web-names`]: () =>
        Response.json({ private: true, names: [{ kind: "chapter", id: "other", name: "Other" }] }),
      "POST /api/jobs": (init) =>
        JSON.parse(String(init.body)).args.shareNames
          ? Response.json(child(4), { status: 202 })
          : Response.json(
              { error: { code: "names_changed", message: "Review names" } },
              { status: 409 },
            ),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Try these chapters again" }));
    const dialog = within(await screen.findByRole("dialog"));
    await dialog.findByRole("checkbox");
    fireEvent.click(dialog.getByRole("button", { name: "Find sources" }));
    await waitFor(() => {
      const sent = requests.mock.calls.find(
        ([url, init]) => init.method === "POST" && String(url).endsWith("/api/jobs"),
      );
      expect(JSON.parse(String(sent?.[1].body ?? "{}")).args).toMatchObject({
        tracks: ["other"],
        shareNames: expect.stringMatching(/^sha256:/),
      });
    });
  });

  it("offers the chapters without sources again", async () => {
    children = [child(1), child(2, failed)];
    mock.logs.set(childId(2), chapterLog);
    const next = child(4, { parentJobId: null, status: "running" });
    const { requests, router } = show(saved(), {
      "POST /api/jobs": () => Response.json(next, { status: 202 }),
    });
    await heading(`Creating ${rig.title}`);
    job = saved(failed);
    const title = await heading("1 chapter needs sources");
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(router.state.location.pathname).toBe(route);
    expect(stages()).toEqual([
      "Plan the topics Done",
      "Find sources for each topic Needs attention 1 of 2 chapters",
    ]);
    expect(screen.getByRole("link", { name: "Open the plan" }).dataset.variant).toBe("primary");
    const retry = screen.getByRole("button", { name: "Try these chapters again" });
    expect(retry.dataset.variant).toBe("outline");
    fireEvent.click(retry);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/activity/${childId(4)}`));
    const sent = requests.mock.calls.find(([, init]) => init.method === "POST");
    expect(JSON.parse(String(sent?.[1].body))).toEqual({
      op: "research",
      rig: rig.uuid,
      args: { tracks: ["other"] },
    });
  });

  it.each([
    [
      creation({ status: "interrupted" }),
      "The app closed before the plan was ready. No course was created.",
      "Back to the form",
    ],
    [
      saved({ status: "interrupted" }),
      "The app closed before research finished. The topics and the sources found so far are saved.",
      "Open the plan",
    ],
  ])("explains an interruption (%#)", async (interrupted, text, button) => {
    show(interrupted);
    await heading("Research was interrupted");
    expect(main()).toContain(text);
    expect(screen.getByRole("link", { name: button })).toBeTruthy();
  });

  it.each([...Object.entries(createCopy.reasons), ["something_new", fallback]])(
    "explains %s without the raw message",
    async (code, text) => {
      const known = code in createCopy.reasons;
      children = [child(1, failed)];
      mock.logs.set(
        childId(1),
        log(childId(1), taskStart("design", 1, "rig"), taskEnd("design", code)),
      );
      show(creation(failed));
      await heading("The course couldn't be created");
      expect(main()).toContain(text);
      expect(main()).toContain("No course was created.");
      expect(main()).not.toContain("private detail");
      if (!known) expect(main()).not.toContain(code);
      if (code === "git_identity")
        expect(screen.getByText('git config --global user.name "Your Name"')).toBeTruthy();
    },
  );

  it("lists the pages that can't be read", async () => {
    const page = `https://tea.example.org/${"long".repeat(40)}`;
    mock.logs.set(creationId, log(creationId, problem("page_unreadable", [page])));
    show(creation(failed));
    await heading("The course couldn't be created");
    expect(screen.getByText(page).className).toContain("break-all");
  });

  it("keeps what was saved", async () => {
    children = [child(1), child(2, failed)];
    mock.logs.set(
      childId(2),
      log(childId(2), start("research"), {
        type: "job_stopped",
        code: "spending_limit",
        message: "private",
      }),
    );
    show(saved(failed));
    await heading("Research didn't finish");
    expect(main()).toContain("The spending limit was reached.");
    expect(main()).toContain("The topics and the sources found so far are saved.");
  });
});

describe("a task that isn't here", () => {
  it("is not found when nobody knows it", async () => {
    show(creation(), {
      [`GET /api/jobs/${creationId}`]: () => new Response(null, { status: 404 }),
    });
    expect(await heading("Task not found")).toBeTruthy();
  });

  it("refuses an address that isn't a task's", async () => {
    show(creation());
    const { router } = renderShell("/create-course/nope");
    expect(await heading("Task not found")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/activity/nope");
  });
});

describe("running creations elsewhere", () => {
  const answerHome = (running: () => Job[]) =>
    fakeApi(
      (url) =>
        url.pathname === "/api/settings"
          ? Response.json(settings)
          : Response.json({ rigs: [], unreadable: [] }),
      { creations: running },
    );

  it("shows a row for each on Home, and refreshes the courses when one ends", async () => {
    let running = [
      creation(),
      creation({ id: childId(5), args: { id: "coffee" }, status: "queued" }),
      creation({ id: childId(6), args: { id: "done" }, status: "failed" }),
    ];
    const requests = answerHome(() => running);
    renderShell("/");
    await screen.findByText("Creating brewing-green-tea");
    expect(
      screen.getAllByRole("link", { name: "Open task" }).map((link) => link.getAttribute("href")),
    ).toEqual([route, `/activity/${childId(5)}`]);
    expect(screen.queryByText("Creating done")).toBeNull();
    const lists = () =>
      requests.mock.calls.filter(
        ([url, init]) => url.pathname === "/api/rigs" && init.method === undefined,
      ).length;
    const before = lists();
    running = running.slice(1);
    await waitFor(() => expect(screen.queryByText("Creating brewing-green-tea")).toBeNull(), {
      timeout: 4000,
    });
    await waitFor(() => expect(lists()).toBeGreaterThan(before));
  });

  it("shows nothing when none runs", async () => {
    answerHome(() => []);
    renderShell("/");
    await screen.findByTestId("how-it-works");
    await screen.findByRole("region", { name: "Your courses" });
    expect(screen.queryByText(/^Creating/)).toBeNull();
  });
});
