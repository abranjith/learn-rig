import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type PlanResponse, planResponseSchema } from "@learn-rig/contract";
import { updateConfig } from "@learn-rig/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { JobRunner } from "../src/jobs/runner.js";
import { copyRig, fixture, headers, token } from "./helpers/fixture.js";
import {
  buildState,
  jobEnd,
  jobStart,
  type LogData,
  LogWriter,
  minute,
  writeLock,
} from "./helpers/job-logs.js";
import { fakePty } from "./helpers/pty.js";

const id = (n: number) => `01ARZ3NDEKTSV4RRFFQ69G5FA${n}`;
let context: Awaited<ReturnType<typeof fixture>>;
let jobs: JobRunner;
let paper: string;
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };

beforeEach(async () => {
  vi.clearAllMocks();
  context = await fixture();
  paper = join(context.home.library.path, "paper");
  jobs = new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: fakePty().pty,
    rigCommand: { file: process.execPath, args: [] },
    newJobId: () => id(9),
    findRig: (rig) => context.cache.rows.find((row) => row.uuid === rig),
    loadedRig: (rig) => context.cache.get(rig)?.rig,
    refresh: (rig) => context.cache.afterJob(rig),
    logger,
  });
});
afterEach(async () => {
  await jobs.stopAll();
  await context.close();
});

const get = (rig = "aws-mini") => {
  const { db, home, cache, clock } = context;
  const services = { db, home, cache, clock, reconcile: async () => ({ imported: 0 }) };
  return createApp({ port: 7317, token, jobs, services, logger }).request(`/api/rigs/${rig}/plan`, {
    headers,
  });
};
const read = async (rig?: string): Promise<PlanResponse> => {
  const response = await get(rig);
  expect(response.status).toBe(200);
  return planResponseSchema.parse(await response.json());
};
async function change(file: string, edit: (text: string) => string) {
  const path = join(paper, file);
  await writeFile(path, edit(await readFile(path, "utf8")));
  await context.cache.refresh();
}

describe("the plan", () => {
  it("has the planned sources, what was left out and the open request", async () => {
    const { rig, plan, pendingChanges, build } = await read();
    expect(rig).toMatchObject({ id: "aws-mini", title: "AWS architecture" });
    expect(plan).toMatchObject({
      status: "approved",
      researched: true,
      leftOut: [expect.objectContaining({ title: "Hybrid connections" })],
      openRequests: [
        expect.objectContaining({ topic: "subnets-and-routing", site: "aws.amazon.com" }),
      ],
    });
    expect(plan.chapters.flatMap(({ topics }) => topics.flatMap((t) => t.sources))).not.toEqual([]);
    expect(pendingChanges).toEqual([]);
    expect(build).toBeNull();
    expect(JSON.stringify(logger.debug.mock.calls)).not.toContain("Hybrid connections");
  });

  it("is valid for a course without planned sources", async () => {
    await copyRig("spanish-mini", join(context.home.library.path, "spanish"));
    await context.cache.refresh();
    const { plan } = await read("spanish-mini");
    expect(plan).toMatchObject({ researched: false, attention: [], openRequests: [] });
    expect(plan.approval).toEqual({ withoutSource: [], unusableSites: [] });
  });

  it("is a draft until it is approved", async () => {
    await change("curriculum.yaml", (text) => text.replace("status: approved", "status: proposed"));
    const { plan } = await read();
    expect(plan.status).toBe("proposed");
    expect(plan.siteAccess.map(({ state }) => state)).not.toContain("waiting");
  });

  it("has the changes that wait, as data", async () => {
    await change(
      "curriculum.yaml",
      (text) =>
        `${text.trimEnd()}\npendingChangeSet:\n  note: less, please\n  changes:\n    - { type: rename, id: vpc-basics, newId: vpcs, title: Networks }\n`,
    );
    const { plan, pendingChanges } = await read();
    expect(plan.pendingChangeSet).toBe(true);
    expect(pendingChanges).toEqual([
      expect.objectContaining({ type: "rename", id: "vpc-basics", title: "Networks" }),
    ]);
  });
});

describe("courses that can't be shown", () => {
  it("answers 404 for an unknown course", async () => {
    const response = await get("nothing");
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "not_found" } });
  });

  it("answers 409 for an ambiguous id", async () => {
    const other = join(context.home.library.path, "other");
    await copyRig("aws-mini", other);
    const manifest = join(other, "rig.yaml");
    await writeFile(
      manifest,
      (await readFile(manifest, "utf8")).replace(
        /^uuid: .*$/m,
        "uuid: 650f350f-0986-4666-a9ed-1adcba192316",
      ),
    );
    await context.cache.refresh();
    const response = await get();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "ambiguous_rig" } });
  });

  it("answers 409 for a course whose folder is gone", async () => {
    const { uuid } = context.cache.resolve("aws-mini");
    await rm(paper, { recursive: true });
    await context.cache.refresh();
    const response = await get(uuid);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "rig_unavailable" } });
  });
});

describe("consent to a Git folder", () => {
  it("is needed outside Git", async () => {
    expect((await read()).needsGitConsent).toBe(true);
  });
  it("isn't needed inside Git", async () => {
    await mkdir(join(paper, ".git"));
    expect((await read()).needsGitConsent).toBe(false);
  });
  it("isn't needed when the learner always allows it", async () => {
    const { home, platform } = context.home;
    await updateConfig(
      home.path,
      (config) => ({ ...config, settings: { ...config.settings, "git-init": "always" } }),
      platform,
    );
    expect((await read()).needsGitConsent).toBe(false);
  });
});

describe("the newest build", () => {
  async function build(n: number, ...events: LogData[]) {
    const { uuid } = context.cache.resolve("aws-mini");
    await new LogWriter(context.home, id(n)).add(jobStart("build", uuid), ...events);
    return events.some(({ type }) => type === "job_end")
      ? undefined
      : writeLock(context.home, `build-${uuid}`, id(n));
  }

  it("is running", async () => {
    await build(1, buildState("running"));
    expect((await read()).build).toMatchObject({ id: id(1), state: "running", reason: null });
  });

  it("waits until a known time", async () => {
    await build(1, buildState("waiting", "usage_limit", minute(60)));
    expect((await read()).build).toMatchObject({
      state: "waiting",
      reason: "usage_limit",
      continuesAt: Date.parse(minute(60)),
    });
  });

  it.each(["review", "spending_limit", "repeated_failures"] as const)(
    "is paused: %s",
    async (reason) => {
      await build(1, buildState("paused", reason), jobEnd());
      expect((await read()).build).toMatchObject({ state: "paused", reason });
    },
  );

  it("was interrupted when its process is gone", async () => {
    const lock = await build(1, buildState("running"));
    await rm(lock ?? "");
    expect((await read()).build).toMatchObject({ state: "stopped", reason: "interrupted" });
  });

  it("finished with lessons it couldn't write", async () => {
    await build(1, buildState("finished", "incomplete"), jobEnd("failed"));
    expect((await read()).build).toMatchObject({ state: "finished", reason: "incomplete" });
  });

  it("replaces an older one", async () => {
    await build(1, buildState("paused", "review"), jobEnd());
    await build(2, buildState("running"));
    expect((await read()).build).toMatchObject({ id: id(2), state: "running" });
  });

  it("is null when the course has only other tasks", async () => {
    const { uuid } = context.cache.resolve("aws-mini");
    await new LogWriter(context.home, id(1)).add(jobStart("author", uuid), jobEnd());
    expect((await read()).build).toBeNull();
  });
});
