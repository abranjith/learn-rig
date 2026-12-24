// @module-tag git
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  apiErrorSchema,
  jobSchema,
  type NewRigRequestInput,
  newRigOptionsSchema,
} from "@learn-rig/contract";
import { newRigWorkDir } from "@learn-rig/contract/node";
import { createJobRepository, updateConfig } from "@learn-rig/store";
import { execa } from "execa";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { type CourseCreation, createCourseCreation } from "../src/courses/create.js";
import { JobRunner } from "../src/jobs/runner.js";
import { copyRig, fixture, headers, host, token } from "./helpers/fixture.js";
import { commit, jobEnd, jobStart, LogWriter } from "./helpers/job-logs.js";
import { fakePty } from "./helpers/pty.js";

const jobId = (n: number) => `01ARZ3NDEKTSV4RRFFQ69G5FA${n}`;
const child = "01ARZ3NDEKTSV4RRFFQ69G5FB1";
// Each answer has a word of its own, so a leak anywhere is found.
const answers = {
  topic: "zebra topic",
  goal: "zebra goal",
  prior: "zebra prior",
  time: "zebra time",
  compare: "zebra compare",
  sources: ["notes"],
  preferSites: ["zebra-prefer.example.org"],
  avoidSites: ["zebra-avoid.example.org"],
  startPages: ["https://zebra-page.example.org/start"],
};
const body = (extra: object = {}): NewRigRequestInput =>
  ({ id: "house-plants", ...answers, gitConsent: true, ...extra }) as NewRigRequestInput;

let context: Awaited<ReturnType<typeof fixture>>;
let fake: ReturnType<typeof fakePty>;
let jobs: JobRunner;
let creation: CourseCreation;
let app: ReturnType<typeof createApp>;
let tmp: string;
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };

beforeEach(async () => {
  for (const log of Object.values(logger)) log.mockReset();
  context = await fixture();
  fake = fakePty();
  tmp = join(context.folder, "tmp");
  await mkdir(tmp);
  const { home, db, cache, clock } = context;
  await updateConfig(home.home.path, (config) => {
    config.sources = {
      notes: { type: "local", root: join(context.folder, "zebra-folder"), addedAt: AT },
      wiki: {
        type: "mcp",
        server: {
          transport: "stdio",
          id: "wiki",
          command: "zebra-command",
          args: ["zebra-arg"],
          env: { KEY: "zebra-value" },
        },
        readTools: [],
        addedAt: AT,
      },
    };
  });
  let id = 0;
  const newJobId = () => jobId(++id);
  jobs = new JobRunner({
    db,
    home,
    clock,
    pty: fake.pty,
    rigCommand: { file: process.execPath, args: ["rig-entry.js"] },
    newJobId,
    findRig: (uuid) => cache.rows.find((row) => row.uuid === uuid),
    loadedRig: (uuid) => cache.get(uuid)?.rig,
    refresh: (uuid) => cache.afterJob(uuid),
    refreshSoon: (uuid) => cache.refreshSoon(uuid),
    refreshAll: () => cache.afterJob(),
    findRigAt: (path) => cache.at(path),
    onFinish: (job, request) => creation.onJobFinish(job, request),
    logger,
  });
  creation = createCourseCreation({ db, home, cache, jobs, clock, logger, newJobId, tmp });
  app = createApp({
    port: 7317,
    token,
    logger,
    jobs,
    services: { db, home, cache, clock, reconcile: async () => ({ imported: 0 }), creation },
  });
});
afterEach(async () => {
  for (const { terminal } of fake.spawns) terminal.exit(1);
  await jobs.stopAll();
  await context.close();
});

const AT = "2026-12-24T00:00:00.000Z";
const library = () => context.home.library.path;
const creating = () => readdir(context.home.layout.creating);
const send = (input: unknown, url = "/api/rigs/new") =>
  app.request(url, { method: "POST", headers, body: JSON.stringify(input) });
async function started(input: unknown = body()) {
  const response = await send(input);
  expect(response.status).toBe(202);
  return jobSchema.parse(await response.json());
}
async function refused(input: unknown, status: number, code: string, path?: string) {
  const [files, spawns] = [await creating(), fake.spawns.length];
  const response = await send(input);
  const { error } = apiErrorSchema.parse(await response.json());
  expect([response.status, error.code]).toEqual([status, code]);
  if (path !== undefined) expect(error.issues?.map((issue) => issue.path)).toEqual([path]);
  expect(await creating()).toEqual(files);
  expect(fake.spawns).toHaveLength(spawns);
}
/** The command wrote something in its work folder. */
async function leftovers(id: string) {
  const work = newRigWorkDir(tmp, id);
  await mkdir(work);
  await writeFile(join(work, "interview.json"), "zebra");
  return work;
}
const ended = (id: string) =>
  vi.waitFor(() => expect(["succeeded", "failed", "cancelled"]).toContain(jobs.require(id).status));
const clean = (id: string) =>
  vi.waitFor(async () => {
    expect(await creating()).toEqual([]);
    expect(existsSync(newRigWorkDir(tmp, id))).toBe(false);
  });
/** What the command does when it saves the outline. */
async function saveCourse(id: string) {
  await copyRig("spanish-mini", join(library(), "house-plants"));
  const parent = new LogWriter(context.home, id);
  await parent.add(jobStart("new", undefined));
  const log = new LogWriter(context.home, child);
  await log.add(jobStart("author", undefined, { parent: id }));
  return { parent, log };
}

describe("starting", () => {
  it("passes the answers in a private file only", async () => {
    const job = await started(body({ flags: { model: "sonnet", maxTotalUsd: 2 } }));
    const file = join(context.home.layout.creating, job.id, "answers.json");
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(answers);
    if (process.platform !== "win32") {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
      expect((await stat(join(file, ".."))).mode & 0o777).toBe(0o700);
    }
    expect(job).toMatchObject({
      op: "new",
      rigUuid: null,
      args: {
        id: "house-plants",
        sources: ["notes"],
        flags: { model: "sonnet", maxTotalUsd: 2 },
      },
    });
    const [spawn] = fake.spawns;
    expect(spawn?.args).toEqual([
      "rig-entry.js",
      "new",
      "house-plants",
      `--in=${library()}`,
      `--answers=${file}`,
      "--git-init",
      "--model=sonnet",
      "--max-total-usd=2",
      `--job-id=${job.id}`,
    ]);
    expect(spawn?.options.cwd).toBe(library());
    spawn?.terminal.exit(1);
    await ended(job.id);
    const seen = JSON.stringify([
      spawn?.args,
      spawn?.options.env,
      await (await app.request("/api/jobs", { headers })).json(),
      context.db.sqlite.prepare("SELECT * FROM job").all(),
      Object.values(logger).map((log) => log.mock.calls),
    ]);
    expect(seen).toContain(job.id);
    expect(seen).not.toContain("zebra");
  });

  it("leaves out the choices that weren't made", async () => {
    const job = await started(body({ sources: [] }));
    expect(job.args).toEqual({ id: "house-plants" });
    expect(fake.spawns[0]?.args.some((arg) => /^--(model|max)/.test(arg))).toBe(false);
  });

  it("asks for consent only where the course needs its own repository", async () => {
    await refused(body({ gitConsent: false }), 409, "git_consent_required", "gitConsent");
    await updateConfig(context.home.home.path, (config) => {
      config.settings["git-init"] = "always";
    });
    await started(body({ gitConsent: false }));
    await updateConfig(context.home.home.path, (config) => {
      delete config.settings["git-init"];
    });
    await mkdir(join(library(), ".git"));
    await started(body({ id: "second", gitConsent: false }));
    // A tick that wasn't needed changes nothing.
    await started(body({ id: "third" }));
    for (const { args } of fake.spawns) expect(args).not.toContain("--git-init");
  });

  it("uses the library that is set now, and never creates that one", async () => {
    const other = join(context.folder, "other");
    await updateConfig(context.home.home.path, (config) => {
      config.library = other;
    });
    await refused(body(), 409, "library_missing");
    expect(existsSync(other)).toBe(false);
    await mkdir(other);
    await started();
    expect(fake.spawns[0]?.args).toContain(`--in=${other}`);
  });

  it("creates the default library", async () => {
    await rm(library(), { recursive: true });
    await started();
    expect(existsSync(library())).toBe(true);
  });

  it("refuses a source that isn't registered, and names it", async () => {
    await refused(body({ sources: ["notes", "gone"] }), 422, "source_not_registered", "sources.1");
    await refused(body({ sources: ["constructor"] }), 422, "source_not_registered", "sources.0");
  });

  it("refuses a name in use", async () => {
    const taken = () => refused(body(), 409, "course_id_taken", "id");
    const folder = join(library(), "house-plants");
    await mkdir(folder);
    await writeFile(join(folder, "notes.txt"), "mine");
    await taken();
    await rm(folder, { recursive: true });
    await writeFile(folder, "a file");
    await taken();
    await rm(folder);
    // The course is in the folder "paper", but its name is in use.
    await refused(body({ id: "aws-mini" }), 409, "course_id_taken", "id");
    await mkdir(folder);
    await started();
  });

  it("starts one of two requests for the same name", async () => {
    const both = await Promise.all([send(body()), send(body())]);
    expect(both.map(({ status }) => status).sort()).toEqual([202, 409]);
    expect(fake.spawns).toHaveLength(1);
    expect(await creating()).toHaveLength(1);
    await refused(body(), 409, "course_id_taken", "id");
  });

  it("counts towards the four tasks", async () => {
    for (const id of ["one", "two", "three", "four"]) await started(body({ id }));
    await refused(body(), 409, "too_many_jobs");
  });

  it("removes the answers when the command can't start", async () => {
    vi.spyOn(fake.pty, "spawn").mockImplementation(() => {
      throw new Error("no terminal");
    });
    expect((await send(body())).status).toBeGreaterThanOrEqual(400);
    expect(await creating()).toEqual([]);
  });
});

describe("the new course", () => {
  it("belongs to the task from its first commit", async () => {
    const job = await started();
    const updates: string[] = [];
    jobs.subscribe(job.id, (update) => updates.push(update.type));
    const { parent, log } = await saveCourse(job.id);
    expect(context.cache.at(join(library(), "house-plants"))).toBeUndefined();
    await log.add(commit("outline"));
    await vi.waitFor(() => expect(jobs.require(job.id).rigUuid).not.toBeNull(), 5000);
    expect(updates).toContain("status");
    const rig = jobs.require(job.id).rigUuid;
    expect(context.cache.at(join(library(), "house-plants"))?.uuid).toBe(rig);
    const response = await send({ op: "approve", rig, args: {} }, "/api/jobs");
    expect([response.status, apiErrorSchema.parse(await response.json()).error.code]).toEqual([
      409,
      "rig_busy",
    ]);
    await log.add(jobEnd());
    await parent.add(jobEnd());
    fake.spawns[0]?.terminal.exit(0);
    await ended(job.id);
    expect(jobs.require(job.id)).toMatchObject({
      status: "succeeded",
      rigUuid: rig,
      args: { id: "house-plants", sources: ["notes"] },
    });
    await clean(job.id);
  });

  it("is found at the end when no commit was seen", async () => {
    const job = await started();
    await copyRig("spanish-mini", join(library(), "house-plants"));
    fake.spawns[0]?.terminal.exit(1);
    await ended(job.id);
    expect(jobs.require(job.id).rigUuid).toBe(
      context.cache.at(join(library(), "house-plants"))?.uuid,
    );
    expect(jobs.require(job.id).rigUuid).not.toBeNull();
  });

  it("stays unnamed when nothing was saved", async () => {
    const job = await started();
    fake.spawns[0]?.terminal.exit(1);
    await ended(job.id);
    expect(jobs.require(job.id)).toMatchObject({ status: "failed", rigUuid: null });
  });
});

describe("cleaning up", () => {
  it.each([
    ["success", () => fake.spawns[0]?.terminal.exit(0)],
    ["a failure", () => fake.spawns[0]?.terminal.exit(1)],
    [
      "a stop",
      (id: string) => {
        jobs.cancel(id);
        fake.spawns[0]?.terminal.exit(130);
      },
    ],
  ])("removes both folders after %s", async (_name, end) => {
    const job = await started();
    await leftovers(job.id);
    end(job.id);
    await ended(job.id);
    await clean(job.id);
  });

  it("removes both folders when the server stops", async () => {
    const job = await started();
    await leftovers(job.id);
    const stopping = jobs.stopAll();
    fake.spawns[0]?.terminal.exit(130);
    await stopping;
    await clean(job.id);
  });

  it("at the start, removes what ended without a server and nothing else", async () => {
    const repo = createJobRepository(context.db, context.clock);
    const [done, unknown, alive, elsewhere] = [1, 2, 3, 4].map(jobId) as [
      string,
      string,
      string,
      string,
    ];
    for (const id of [done, alive]) {
      repo.insertShellJob({ id, op: "new", rigUuid: null, args: { id: "house-plants" } });
      repo.markRunning(id);
    }
    repo.finishJob(done, { status: "failed", exitCode: 1, endedAt: new Date(1) });
    const { creating: root } = context.home.layout;
    for (const name of [done, unknown, alive, "mine"]) {
      await mkdir(join(root, name));
      await writeFile(join(root, name, "answers.json"), "zebra");
    }
    for (const id of [done, unknown, alive, elsewhere]) await leftovers(id);
    await creation.reconcile();
    expect((await creating()).sort()).toEqual([alive, "mine"].sort());
    expect(await readdir(join(root, alive))).toEqual([]);
    expect(await readdir(join(root, "mine"))).toEqual(["answers.json"]);
    // The last one belongs to another home: nothing here names it.
    expect((await readdir(tmp)).sort()).toEqual(
      [alive, elsewhere].map((id) => newRigWorkDir("", id).replace(/^[\\/]/, "")).sort(),
    );
    expect(JSON.stringify(Object.values(logger).map((log) => log.mock.calls))).not.toContain(
      "zebra",
    );
  });
});

// Only Windows refuses to remove a folder that a process works in.
it.runIf(process.platform === "win32")(
  "keeps the private folder while the work folder is in use, and tries again at the next start",
  async () => {
    const id = jobId(1);
    await mkdir(join(context.home.layout.creating, id));
    await writeFile(join(context.home.layout.creating, id, "answers.json"), "zebra");
    const work = await leftovers(id);
    const agent = execa(process.execPath, ["-e", "console.log(1); setInterval(() => {}, 1000)"], {
      cwd: work,
      buffer: false,
      reject: false,
    });
    try {
      await once(agent.stdout, "data");
      await creation.reconcile();
      expect(await creating()).toEqual([id]);
      expect(await readdir(join(context.home.layout.creating, id))).toEqual([]);
      expect(logger.warn).toHaveBeenCalledOnce();
    } finally {
      agent.kill("SIGKILL");
      await agent;
    }
    await creation.reconcile();
    await clean(id);
  },
);

describe("the options", () => {
  const get = async () => {
    const response = await app.request("/api/new-rig-options", { headers });
    expect(response.status).toBe(200);
    return newRigOptionsSchema.strict().parse(await response.json());
  };

  it("show of a source its id and type, and nothing else", async () => {
    const options = await get();
    expect(options).toEqual({
      library: { path: library(), state: "ready" },
      needsGitConsent: true,
      sources: [
        { id: "notes", type: "local" },
        { id: "wiki", type: "mcp" },
      ],
      takenIds: ["aws-mini", "paper"],
    });
  });

  it("list the names in use, without folders a course can go in", async () => {
    await mkdir(join(library(), "empty"));
    await mkdir(join(library(), "in-use", "sub"), { recursive: true });
    await mkdir(join(library(), "Not An Id", "sub"), { recursive: true });
    expect((await get()).takenIds).toEqual(["aws-mini", "in-use", "paper"]);
  });

  it("say when the chosen library is gone", async () => {
    await updateConfig(context.home.home.path, (config) => {
      config.library = join(context.folder, "gone");
      config.settings["git-init"] = "always";
    });
    expect(await get()).toMatchObject({ library: { state: "missing" }, needsGitConsent: false });
  });
});

describe("security", () => {
  const good = JSON.stringify(body());
  it.each([
    ["no token", { authorization: undefined }, 401],
    ["a wrong token", { authorization: "Bearer wrong" }, 401],
    ["another host", { host: "other.invalid:7317" }, 421],
    ["another origin", { origin: "http://other.invalid" }, 403],
  ] as const)("both routes refuse %s", async (_name, change, status) => {
    const sent = Object.fromEntries(
      Object.entries({ ...headers, ...change }).filter(([, value]) => value !== undefined),
    ) as Record<string, string>;
    const options = await app.request("/api/new-rig-options", { headers: sent });
    const create = await app.request("/api/rigs/new", {
      method: "POST",
      headers: sent,
      body: good,
    });
    expect([options.status, create.status]).toEqual([status, status]);
    expect(fake.spawns).toEqual([]);
    expect(await creating()).toEqual([]);
  });

  it("a creation needs an origin, JSON and a short body", async () => {
    const { origin: _origin, ...noOrigin } = headers;
    const status = async (sent: Record<string, string>, content: string) =>
      (await app.request("/api/rigs/new", { method: "POST", headers: sent, body: content })).status;
    expect(await status(noOrigin, good)).toBe(403);
    expect(await status({ ...headers, "content-type": "text/plain" }, good)).toBe(415);
    expect(await status(headers, JSON.stringify(body({ topic: "a".repeat(65_536) })))).toBe(413);
    expect(await status(headers, "{")).toBeGreaterThanOrEqual(400);
    expect(fake.spawns).toEqual([]);
  });

  it.each([
    { path: "C:\\x" },
    { dir: "/x" },
    { in: "/x" },
    { command: "x" },
    { args: ["x"] },
    { flags: { dryRun: true } },
    { flags: { model: "--in=/x" } },
    { id: "../x" },
    { id: "C:\\x" },
    { id: "a/b" },
    { id: "--in" },
    { sources: ["unknown"] },
    { sources: [{ type: "local", root: "/x" }] },
  ])("refuses %j", async (extra) => {
    const response = await send(body(extra));
    expect(response.status).toBe(422);
    expect(fake.spawns).toEqual([]);
    expect(await creating()).toEqual([]);
  });

  it("keeps `new` out of the other ways in", async () => {
    // The course with the id "new", which doesn't exist here.
    expect((await app.request("/api/rigs/new", { headers: { ...headers, host } })).status).toBe(
      404,
    );
    expect((await send({ op: "new", ...body() }, "/api/jobs")).status).toBe(422);
  });
});
