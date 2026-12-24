import {
  type Job,
  type JobLogEvent,
  jobLogEventSchema,
  type RefreshPlan,
} from "@learn-rig/contract";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { followUp, isStaleRefresh } from "../../../src/features/jobs/refresh-preview.js";
import { detail, fakeApi, rig, settings } from "../../support/fake-api.js";
import { renderShell } from "../../support/render.js";
import { id, jobFixture } from "./fixtures.js";

const mock = vi.hoisted(() => ({ events: [] as JobLogEvent[] }));
vi.mock("../../../src/features/jobs/stream.js", () => ({
  useJobStream: () => ({
    events: mock.events,
    child: undefined,
    connection: "closed",
    send() {},
    resize() {},
    truncated: false,
  }),
  readJobEvents: async () => mock.events,
}));

const other = "01ARZ3NDEKTSV4RRFFQ69G5FC9";
const digest = `sha256:${"a".repeat(64)}`;
const newDigest = `sha256:${"b".repeat(64)}`;
const record = {
  node: "first-topic",
  recordId: "guide",
  via: { type: "web" as const, tool: "web", url: "https://docs.example.org/guide" },
};
const nothing: RefreshPlan = {
  digest,
  checked: 3,
  unchanged: 3,
  changed: [],
  unreadable: [],
  rewrite: [],
  leftAlone: [],
};
const one: RefreshPlan = {
  ...nothing,
  unchanged: 2,
  changed: [{ ...record, fetchedAt: "2026-11-02T10:00:00Z" }],
  rewrite: [{ node: "first-topic", levels: ["L0"], bridges: [], checkedByPerson: [] }],
};
const course = {
  ...detail,
  manifest: { ...detail.manifest, bridges: [{ id: "azure", label: "Azure", familiar: "Azure" }] },
};
const check = (extra: Partial<Job> = {}) =>
  jobFixture({ op: "refresh", args: { checkOnly: true, node: "first-topic" }, ...extra });
const event = (plan: RefreshPlan) =>
  jobLogEventSchema.parse({
    v: 1,
    seq: 4,
    jobId: id,
    at: "2026-12-16T00:00:00.000Z",
    type: "refresh_plan",
    ...plan,
  });

function open(
  plan: RefreshPlan | undefined,
  {
    job = check(),
    newest = job,
    path = `/activity/${id}`,
  }: { job?: Job; newest?: Job; path?: string } = {},
) {
  mock.events = plan ? [event(plan)] : [];
  const request = fakeApi((url, init) => {
    if (url.pathname === "/api/settings") return Response.json(settings);
    if (url.pathname === "/api/jobs" && init.method === "POST")
      return Response.json(check({ id: other, status: "running" }), { status: 202 });
    if (url.pathname === "/api/jobs")
      return Response.json(url.searchParams.get("op") === "refresh" ? [newest] : []);
    if (url.pathname === `/api/jobs/${other}`)
      return Response.json(check({ id: other, status: "running" }));
    if (url.pathname.startsWith("/api/jobs/")) return Response.json(job);
    if (url.pathname.endsWith("/flags")) return Response.json([]);
    return Response.json(course);
  });
  const { router } = renderShell(path);
  const posted = () =>
    request.mock.calls
      .filter(([, init]) => init.method === "POST")
      .map(([, init]) => JSON.parse(String(init.body)));
  return { router, posted };
}
const panel = async () => within(await screen.findByRole("region", { name: "Sources checked" }));

beforeEach(() => {
  mock.events = [];
});

describe("what a check found", () => {
  it("says when nothing changed, and offers nothing", async () => {
    open(nothing);
    const view = await panel();
    expect(
      view.getByText("3 checked · 3 unchanged · 0 changed · 0 could not be read"),
    ).toBeTruthy();
    expect(view.getByText("Every source is unchanged. Your lessons are up to date.")).toBeTruthy();
    expect(view.queryByRole("button")).toBeNull();
  });

  it("lists what changed and rewrites that list only, in the same scope", async () => {
    const { posted, router } = open(one);
    const view = await panel();
    expect(view.getByText(/^docs\.example\.org\/guide, last read .*2026/)).toBeTruthy();
    expect(await view.findByText("First topic")).toBeTruthy();
    expect(view.getByText("Start")).toBeTruthy();
    expect(view.getByText("Nothing has been rewritten yet.")).toBeTruthy();
    fireEvent.click(await view.findByRole("button", { name: "Rewrite 1 lesson" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/activity/${other}`));
    expect(posted()).toEqual([
      {
        op: "refresh",
        rig: rig.uuid,
        args: { node: "first-topic", checkOnly: false, includeUnreadable: false, expect: digest },
      },
    ]);
  });

  it.each([
    [["L0", "L1"], ["azure"], "Rewrite 2 lessons and 1 comparison"],
    [[], ["azure"], "Rewrite 1 comparison"],
    [["L0", "L1"], [], "Rewrite 2 lessons"],
  ])("counts %j and %j", async (levels, bridges, name) => {
    open({ ...one, rewrite: [{ node: "first-topic", levels, bridges, checkedByPerson: [] }] });
    const view = await panel();
    expect(await view.findByRole("button", { name })).toBeTruthy();
    if (bridges.length > 0) expect(view.getByText(/Comparison with Azure/)).toBeTruthy();
  });

  it("points out lessons that a person checked", async () => {
    open({ ...one, rewrite: one.rewrite.map((item) => ({ ...item, checkedByPerson: ["L0"] })) });
    expect(
      (await panel()).getByText("Checked by a person. It will need checking again."),
    ).toBeTruthy();
  });

  it("explains sources it could not read, without a button", async () => {
    open({
      ...nothing,
      unchanged: 1,
      unreadable: [
        { ...record, code: "not_found" },
        {
          ...record,
          recordId: "b",
          via: { type: "local", source: "notes", path: "a.md" },
          code: "odd",
        },
      ],
      leftAlone: [{ node: "first-topic", levels: ["L0"], bridges: [] }],
    });
    const view = await panel();
    expect(view.getByText("docs.example.org/guide: It wasn't found.")).toBeTruthy();
    expect(view.getByText("a.md: It could not be opened.")).toBeTruthy();
    expect(view.getByText(/because their source could not be read/)).toBeTruthy();
    expect(await view.findByText("First topic: Start")).toBeTruthy();
    expect(view.queryByText(/up to date/)).toBeNull();
    expect(view.queryByRole("button")).toBeNull();
  });

  it("shows topics that left the course as words", async () => {
    open({
      ...one,
      rewrite: [{ node: "old-topic", levels: ["L0"], bridges: [], checkedByPerson: [] }],
    });
    expect((await panel()).getAllByText("old topic").length).toBeGreaterThan(0);
  });

  it("loses its button once a newer check or rewrite exists", async () => {
    open(one, { newest: check({ id: other }) });
    const view = await panel();
    expect(await view.findByText("First topic")).toBeTruthy();
    await waitFor(() => expect(view.queryByRole("button", { name: /^Rewrite/ })).toBeNull());
    expect(view.queryByText("Nothing has been rewritten yet.")).toBeNull();
  });

  it.each([
    ["a check that still runs", check({ status: "running" }), one],
    ["a check that failed", check({ status: "failed" }), one],
    ["a rewrite", check({ args: { expect: digest } }), one],
    ["a check without a list", check(), undefined],
  ])("isn't shown for %s", async (_name, job, plan) => {
    open(plan, { job });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("region", { name: "Sources checked" })).toBeNull();
  });
});

describe("a list that is out of date", () => {
  const job = check({
    status: "failed",
    exitCode: 3,
    args: { node: "first-topic", expect: digest, flags: { model: "haiku" } },
  });

  it("says that nothing was rewritten and checks again", async () => {
    const { posted } = open({ ...one, digest: newDigest }, { job });
    const view = await panel();
    expect(view.getByRole("alert").textContent).toBe(
      "The sources changed again since this list was made. Nothing was rewritten.",
    );
    expect(screen.queryByText(/^Exit code/)).toBeNull();
    expect(view.queryByRole("button", { name: /^Rewrite/ })).toBeNull();
    fireEvent.click(await view.findByRole("button", { name: "Check again" }));
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]).toEqual({
      op: "refresh",
      rig: rig.uuid,
      flags: { model: "haiku" },
      args: { node: "first-topic", checkOnly: true, includeUnreadable: false },
    });
  });

  it("isn't confused with a rewrite that failed for another reason", () => {
    expect(isStaleRefresh(job, [event({ ...one, digest: newDigest })])).toBe(true);
    expect(isStaleRefresh(job, [event(one)])).toBe(false);
    expect(isStaleRefresh(job, [])).toBe(false);
    expect(
      isStaleRefresh({ ...job, status: "succeeded" }, [event({ ...one, digest: newDigest })]),
    ).toBe(false);
  });
});

describe("followUp", () => {
  it("keeps the options but never a preview flag", () => {
    const job = check({
      args: {
        track: "one",
        includeUnreadable: true,
        limit: 2,
        flags: { dryRun: true, model: "x" },
      },
    });
    expect(followUp(job, { expect: digest })).toEqual({
      op: "refresh",
      rig: rig.uuid,
      flags: { model: "x" },
      args: { track: "one", includeUnreadable: true, limit: 2, checkOnly: false, expect: digest },
    });
  });

  it("is nothing for a course that is gone", () => {
    expect(followUp(check({ rigUuid: null }), { expect: digest })).toBeUndefined();
  });
});

describe("in Course tools", () => {
  const path = `/courses/${rig.uuid}/tools`;
  it("keeps the newest check that waits for the learner", async () => {
    open(one, { path });
    expect(await (await panel()).findByRole("button", { name: "Rewrite 1 lesson" })).toBeTruthy();
  });

  it("doesn't keep a check that found nothing to rewrite", async () => {
    open(nothing, { path });
    await screen.findByRole("region", { name: "Write and improve" });
    expect(screen.queryByRole("region", { name: "Sources checked" })).toBeNull();
  });
});
