import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  BUILD_REASONS,
  type BuildSummary,
  buildListSchema,
  buildSummarySchema,
  jobSchema,
} from "@learn-rig/contract";
import { createBuildControl, readBuildControl } from "@learn-rig/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { JobRunner } from "../src/jobs/runner.js";
import { fixture, headers, token } from "./helpers/fixture.js";
import {
  buildState,
  commit,
  jobEnd,
  jobStart,
  type LogData,
  LogWriter,
  minute,
  plan,
  taskEnd,
  taskStart,
  writeLock,
} from "./helpers/job-logs.js";
import { fakePty } from "./helpers/pty.js";

const id = (n: number) => `01ARZ3NDEKTSV4RRFFQ69G5FA${n}`;
const lesson = "node:subnets-and-routing/L1";
let context: Awaited<ReturnType<typeof fixture>>;
let fake: ReturnType<typeof fakePty>;
let jobs: JobRunner;
let uuid: string;
let locks: string[];
beforeEach(async () => {
  context = await fixture();
  uuid = context.cache.resolve("aws-mini").uuid;
  fake = fakePty();
  locks = [];
  jobs = server();
});
afterEach(async () => {
  for (const { terminal } of fake.spawns) terminal.exit(1);
  await jobs.stopAll();
  await context.close();
});

function server() {
  return new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: fake.pty,
    rigCommand: { file: process.execPath, args: [] },
    newJobId: () => id(9),
    findRig: (rig) => context.cache.rows.find((row) => row.uuid === rig),
    loadedRig: (rig) => context.cache.get(rig)?.rig,
    refresh: (rig) => context.cache.afterJob(rig),
    logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
}
function request(path: string, body?: unknown, extra: Record<string, string | undefined> = {}) {
  const sent = Object.entries({ ...headers, ...extra }).filter(
    (entry): entry is [string, string] => entry[1] !== undefined,
  );
  return createApp({ port: 7317, token, jobs }).request(path, {
    headers: Object.fromEntries(sent),
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
  });
}
const active = async () =>
  buildListSchema.parse(await (await request("/api/builds/active")).json());
const summary = async (n: number): Promise<BuildSummary | undefined> =>
  jobSchema.parse(await (await request(`/api/jobs/${id(n)}`)).json()).build;

/** A build from the terminal: it runs until its log has a `job_end`. */
async function build(n: number, events: LogData[], { rig = uuid, args = {} } = {}) {
  const log = new LogWriter(context.home, id(n));
  await log.add(jobStart("build", rig, { args }), ...events);
  if (!events.some(({ type }) => type === "job_end")) {
    locks.push(await writeLock(context.home, `build-${rig}`, id(n)));
    await createBuildControl(context.home.layout.builds, id(n), {
      rigUuid: rig,
      pauseAfterPart: false,
    });
  }
  return log;
}
async function part(n: number, parent: number, events: LogData[], phase = "l1-networking") {
  const log = new LogWriter(context.home, id(n));
  await log.add(jobStart("author", uuid, { parent: id(parent), args: { phase } }), ...events);
  return log;
}
/** Another course, with the same content. */
async function secondCourse() {
  const folder = join(context.home.library.path, "second");
  await cp(join(context.home.library.path, "paper"), folder, { recursive: true });
  const manifest = join(folder, "rig.yaml");
  const other = "f0000000-0000-4000-8000-000000000001";
  await writeFile(manifest, (await readFile(manifest, "utf8")).replace(uuid, other));
  await context.cache.refresh();
  return other;
}

describe("states", () => {
  it.each(BUILD_REASONS)("passes on the reason %s", async (reason) => {
    await build(1, [buildState("stopped", reason), jobEnd("failed")]);
    await jobs.reconcile();
    expect(await summary(1)).toMatchObject({ state: "stopped", reason, continuesAt: null });
  });

  it.each(["running", "waiting", "paused", "stopped", "finished"] as const)(
    "shows a build that is %s",
    async (state) => {
      const live = state === "running" || state === "waiting";
      const reason =
        state === "waiting" ? "usage_limit" : state === "paused" ? "review" : undefined;
      await build(1, [
        buildState(state, reason, state === "waiting" ? minute(60) : undefined),
        ...(live ? [] : [jobEnd()]),
      ]);
      await jobs.reconcile();
      expect(await summary(1)).toMatchObject({
        state,
        reason: reason ?? null,
        continuesAt: state === "waiting" ? Date.parse(minute(60)) : null,
        latest: true,
        title: "AWS architecture",
        contentAt: expect.any(Number),
      });
      expect((await active()).map((item) => item.state)).toEqual(
        live || state === "paused" ? [state] : [],
      );
    },
  );

  it.each([
    ["cancelled", { state: "stopped", reason: "cancelled" }],
    ["failed", { state: "stopped", reason: "job_stopped" }],
    ["succeeded", { state: "finished", reason: "complete" }],
  ] as const)("takes the state of a build that said nothing from %s", async (status, expected) => {
    await build(1, [jobEnd(status)]);
    await jobs.reconcile();
    expect(await summary(1)).toMatchObject(expected);
  });

  it("calls a build interrupted when its process is gone", async () => {
    await build(1, [buildState("running")]);
    for (const lock of locks) await rm(lock);
    await jobs.reconcile();
    expect(await summary(1)).toMatchObject({ state: "stopped", reason: "interrupted" });
    expect(await active()).toEqual([]);
  });
});

describe("progress", () => {
  it("comes from the course, so a retry never changes a total", async () => {
    await build(1, [buildState("running")]);
    await writeLock(context.home, uuid, id(2));
    const log = await part(2, 1, [plan(lesson), taskStart(lesson)]);
    await jobs.reconcile();
    const totals = async () => {
      const { progress } = (await summary(1)) ?? {};
      return { lessons: progress?.lessons, part: progress?.part };
    };
    await vi.waitFor(async () => expect((await totals()).part?.id).toBe("l1-networking"), 3000);
    const before = await totals();
    expect(before).toMatchObject({
      lessons: { done: 6, total: 7 },
      part: { number: 2, of: 3, unit: "lesson", done: 1, total: 2 },
    });
    await log.add(
      { type: "retry", taskId: "node-subnets-and-routing-l1", attempt: 1, reason: "gates" },
      taskStart(lesson, 2),
    );
    await vi.waitFor(
      async () => expect((await summary(1))?.progress?.now?.action).toBe("retrying"),
      3000,
    );
    expect(await totals()).toEqual(before);
  });

  it("counts the tasks of a part with flashcards", async () => {
    const manifest = join(context.home.library.path, "paper", "rig.yaml");
    const text = await readFile(manifest, "utf8");
    await writeFile(
      manifest,
      text.replace(
        "ops:\n",
        "  - id: cards\n    title: Flashcards\n    op: assess\n    args: { what: cards, tracks: [networking] }\nops:\n",
      ),
    );
    await context.cache.refresh();
    const scopes = ["node:vpc-basics/cards", "node:subnets-and-routing/cards"];
    await build(1, [buildState("stopped", "cancelled"), jobEnd("cancelled")]);
    await part(
      2,
      1,
      [plan(...scopes), taskStart(scopes[0] ?? ""), taskEnd(scopes[0] ?? ""), jobEnd("cancelled")],
      "cards",
    );
    await jobs.reconcile();
    expect((await summary(1))?.progress?.part).toMatchObject({
      id: "cards",
      unit: "card",
      number: 4,
      of: 4,
      done: 1,
      total: 2,
    });
  });

  it("names what couldn't be written until it is", async () => {
    const problem = (scope: string, node: string, code: string) => ({
      scope,
      node,
      ...(scope.endsWith("L1") ? { level: "L1" as const } : {}),
      code,
      message: "private detail",
    });
    await build(1, [
      buildState("finished", "incomplete"),
      {
        type: "part_end",
        part: "l1-networking",
        index: 2,
        of: 3,
        done: 1,
        total: 2,
        status: "incomplete",
        jobs: [id(2)],
        costUsd: 0,
        failed: [
          problem(lesson, "subnets-and-routing", "source_missing"),
          // Written since, so it isn't missing any more.
          problem("node:vpc-basics/L1", "vpc-basics", "gates"),
        ],
        skipped: [problem("node:networking-boss/scenarios", "networking-boss", "needs_lessons")],
      },
      jobEnd("failed"),
    ]);
    await jobs.reconcile();
    const { progress } = (await summary(1)) ?? {};
    expect(progress).toMatchObject({
      unwrittenCount: 2,
      unfinished: true,
      now: null,
      timeLeft: null,
      unwritten: [
        {
          node: "subnets-and-routing",
          topic: "Subnets and route tables",
          depth: "Working knowledge",
          reason: "source",
        },
        {
          node: "networking-boss",
          topic: "Networking review",
          depth: null,
          reason: "earlier_lesson",
        },
      ],
    });
    expect(JSON.stringify(progress)).not.toContain("private");
  });

  it("is left out for an older build and for a course that is gone", async () => {
    await build(1, [buildState("paused", "review"), jobEnd()]);
    await build(2, [buildState("paused", "usage_limit"), jobEnd()]);
    await jobs.reconcile();
    expect(await summary(1)).toMatchObject({ latest: false, progress: null });
    expect((await summary(2))?.progress).not.toBeNull();
    await rm(join(context.home.library.path, "paper"), { recursive: true });
    await context.cache.refresh();
    expect(await summary(2)).toMatchObject({ latest: true, progress: null });
  });
});

describe("active builds", () => {
  it("are the newest of each course: running, then waiting, then paused", async () => {
    const other = await secondCourse();
    await build(1, [buildState("paused", "review"), jobEnd()], { rig: other });
    await build(2, [buildState("paused", "usage_limit"), jobEnd()]);
    await build(3, [buildState("waiting", "course_busy")]);
    await jobs.reconcile();
    expect((await active()).map((item) => [item.id, item.state])).toEqual([
      [id(3), "waiting"],
      [id(1), "paused"],
    ]);
    await build(4, [buildState("running")], { rig: other });
    await jobs.reconcile();
    expect((await active()).map((item) => item.id)).toEqual([id(4), id(3)]);
  });

  it("find a build from the terminal without being told", async () => {
    await build(1, [buildState("running")], { args: { pauseAfterPart: false } });
    expect(await active()).toMatchObject([{ id: id(1), origin: "cli", pauseAfterPart: false }]);
  });

  it("leave out a paused build with nothing left to write", async () => {
    const paper = join(context.home.library.path, "paper");
    const manifest = join(paper, "rig.yaml");
    const text = await readFile(manifest, "utf8");
    await writeFile(manifest, text.replace(/ {2}- id: l1-networking[\s\S]*(?=ops:\n)/, ""));
    await context.cache.refresh();
    await build(1, [buildState("paused", "review"), jobEnd()]);
    expect(await active()).toEqual([]);
    expect((await summary(1))?.progress?.unfinished).toBe(false);
  });
});

describe("controls", () => {
  it("switch the pause of a build from the terminal", async () => {
    await build(1, [buildState("running")]);
    const response = await request(`/api/builds/${id(1)}/pause-after-part`, { enabled: true });
    expect(response.status).toBe(200);
    expect(buildSummarySchema.parse(await response.json()).pauseAfterPart).toBe(true);
    expect(await readBuildControl(context.home.layout.builds, id(1))).toMatchObject({
      pauseAfterPart: true,
    });
    await request(`/api/builds/${id(1)}/pause-after-part`, { enabled: false });
    expect((await summary(1))?.pauseAfterPart).toBe(false);
  });

  it("refuse to switch a build that has ended", async () => {
    await build(1, [buildState("paused", "review"), jobEnd()]);
    const response = await request(`/api/builds/${id(1)}/pause-after-part`, { enabled: true });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "not_running" } });
  });

  it("hide a paused build, again without harm, until a new one", async () => {
    await build(1, [buildState("paused", "review"), jobEnd()]);
    for (const _again of [1, 2]) {
      const response = await request(`/api/builds/${id(1)}/dismiss`, {});
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ dismissed: true, state: "paused" });
    }
    expect(await active()).toEqual([]);
    await build(2, [buildState("running")]);
    await jobs.reconcile();
    expect((await active()).map((item) => item.id)).toEqual([id(2)]);
    const response = await request(`/api/builds/${id(2)}/dismiss`, {});
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "not_paused" } });
  });

  it("know only builds", async () => {
    await new LogWriter(context.home, id(1)).add(jobStart("author", uuid), commit("x"), jobEnd());
    await jobs.reconcile();
    for (const n of [1, 5]) {
      expect((await request(`/api/builds/${id(n)}/dismiss`, {})).status).toBe(404);
      const pause = await request(`/api/builds/${id(n)}/pause-after-part`, { enabled: true });
      expect(pause.status).toBe(404);
    }
  });
});

describe("requests that aren't allowed", () => {
  const routes = [
    ["/api/builds/active", undefined],
    [`/api/builds/${id(1)}/pause-after-part`, { enabled: true }],
    [`/api/builds/${id(1)}/dismiss`, {}],
    ["/api/jobs", { op: "build", rig: "72b1b4b8-a232-4270-87ad-a64eb202e625", args: {} }],
  ] as const;
  beforeEach(() => build(1, [buildState("running")]));
  afterEach(async () => {
    expect(fake.spawns).toEqual([]);
    expect(await readBuildControl(context.home.layout.builds, id(1))).toMatchObject({
      pauseAfterPart: false,
    });
  });

  it.each(routes)("%s needs the token and this page", async (path, body) => {
    expect((await request(path, body, { authorization: undefined })).status).toBe(401);
    const foreign = await request(path, body, { origin: "http://other.invalid" });
    expect(foreign.status).toBe(403);
  });

  it.each([
    [`/api/builds/${id(1)}/pause-after-part`, { enabled: true, path: "C:/courses" }],
    [`/api/builds/${id(1)}/pause-after-part`, { enabled: "yes" }],
    [`/api/builds/${id(1)}/pause-after-part`, {}],
    [`/api/builds/${id(1)}/dismiss`, { path: "/etc" }],
    ["/api/builds/..%2F..%2Fconfig/pause-after-part", { enabled: true }],
    ["/api/builds/not-an-id/dismiss", {}],
    ["/api/jobs", { op: "build", rig: "C:/courses/paper", args: {} }],
    ["/api/jobs", { ...routes[3][1], args: { path: "C:/courses/paper" } }],
    ["/api/jobs", { ...routes[3][1], command: "calc" }],
    ["/api/jobs", { ...routes[3][1], args: { maxTotalUsd: "1 --approve" } }],
  ])("%s refuses %j", async (path, body) => {
    expect((await request(path, body)).status).toBe(422);
  });
});
