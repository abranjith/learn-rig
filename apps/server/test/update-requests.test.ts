import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  apiErrorSchema,
  type OpenWeb,
  openWebNames,
  openWebNamesDigest,
  openWebSchema,
  type PlanResponse,
  planResponseSchema,
  type Rig,
  sharedNames,
} from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { JobRunner } from "../src/jobs/runner.js";
import { copyRig, fixture, headers, token } from "./helpers/fixture.js";
import { jobEnd, jobStart, LogWriter } from "./helpers/job-logs.js";
import { fakePty } from "./helpers/pty.js";

/** Changing an approved course from the app (FEAT-030). */

let context: Awaited<ReturnType<typeof fixture>>;
let fake: ReturnType<typeof fakePty>;
let jobs: JobRunner;
let uuid: string;
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
const STALE = `sha256:${"0".repeat(64)}`;

beforeEach(async () => {
  vi.clearAllMocks();
  context = await fixture();
  fake = fakePty();
  uuid = context.cache.resolve("aws-mini").uuid;
  let id = 0;
  jobs = new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: fake.pty,
    rigCommand: { file: process.execPath, args: ["rig-entry.js"] },
    newJobId: () => `01ARZ3NDEKTSV4RRFFQ69G5FA${++id}`,
    findRig: (rig) => context.cache.rows.find((row) => row.uuid === rig),
    loadedRig: (rig) => context.cache.get(rig)?.rig,
    refresh: (rig) => context.cache.afterJob(rig),
    logger,
  });
});
afterEach(async () => {
  for (const { terminal } of fake.spawns) terminal.exit(1);
  await jobs.stopAll();
  await context.close();
});

const call = (path: string, body?: unknown, extra: Record<string, string | undefined> = {}) => {
  const { db, home, cache, clock } = context;
  const services = { db, home, cache, clock, reconcile: async () => ({ imported: 0 }) };
  const sent = Object.entries({ ...headers, ...extra }).filter(
    (entry): entry is [string, string] => entry[1] !== undefined,
  );
  return createApp({ port: 7317, token, jobs, services, logger }).request(path, {
    headers: Object.fromEntries(sent),
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
  });
};
const send = (
  op: string,
  args: unknown,
  { rig = uuid, ...extra }: Record<string, string | undefined> = {},
) => call("/api/jobs", { op, rig, args }, extra);
const errorOf = async (response: Response) => apiErrorSchema.parse(await response.json()).error;
const loaded = (id = uuid) => context.cache.get(id)?.rig as Rig;
const plan = async (rig = "aws-mini"): Promise<PlanResponse> => {
  const response = await call(`/api/rigs/${rig}/plan`);
  expect(response.status).toBe(200);
  return planResponseSchema.parse(await response.json());
};
const names = async (op: string, args: unknown): Promise<OpenWeb> => {
  const response = await call(`/api/rigs/${uuid}/open-web-names`, { op, args });
  expect(response.status).toBe(200);
  return openWebSchema.parse(await response.json());
};
async function edit(file: string, change: (text: string) => string) {
  const path = join(context.home.library.path, "paper", file);
  await writeFile(path, change((await readFile(path, "utf8")).replaceAll("\r\n", "\n")));
  await context.cache.refresh();
}
async function withUpdate() {
  const update = await readFile(
    new URL("../../../fixtures/updates/aws-mini.yaml", import.meta.url),
    "utf8",
  );
  await edit("rig.yaml", (text) => text.replace(/^contract: .*$/m, "contract: ^1.4.0"));
  await edit("curriculum.yaml", (text) => `${text}${update.replaceAll("\r\n", "\n")}`);
}
async function spanish(): Promise<string> {
  await copyRig("spanish-mini", join(context.home.library.path, "spanish"));
  await context.cache.refresh();
  return context.cache.resolve("spanish-mini").uuid;
}

describe("what needs a plan or a look first", () => {
  it.each([
    ["a chapter at a depth no part covers", "author", { level: "L1", tracks: ["compute"] }],
    ["the whole course at that depth", "author", { level: "L1" }],
    ["a topic at that depth", "author", { level: "L1", node: "instance-basics" }],
    ["several topics", "author", { level: "L1", nodes: ["instance-basics", "vpc-basics"] }],
  ])("refuses %s", async (_name, op, args) => {
    const response = await send(op, args);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("needs_plan");
    expect(fake.spawns).toEqual([]);
    expect(jobs.list({ limit: 10 })).toEqual([]);
  });

  it("refuses to rewrite from changed sources before a look at them", async () => {
    const response = await send("refresh", { track: "networking" });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("needs_preview");
    expect(fake.spawns).toEqual([]);
  });

  it.each([
    ["a depth that a part covers", "author", { level: "L1", tracks: ["networking"] }],
    ["the first depth", "author", { level: "L0" }],
    ["a rewrite", "author", { level: "L0", nodes: ["vpc-basics"], regenerate: true }],
    ["a check of the sources", "refresh", { checkOnly: true }],
    ["the rewrite of a list that was looked at", "refresh", { expect: STALE }],
  ])("starts %s at once", async (_name, op, args) => {
    expect((await send(op, args)).status).toBe(202);
    expect(fake.spawns).toHaveLength(1);
  });
});

describe("the names a search may use", () => {
  it.each([
    ["a note", "revise", { note: "Add a chapter" }],
    ["deeper lessons", "revise", { deepen: { tracks: ["compute"] } }],
    ["a search for sources", "research", { tracks: ["compute"] }],
  ])("are agreed to, exactly, for %s", async (_name, op, args) => {
    const missing = await send(op, args);
    expect(missing.status).toBe(409);
    expect((await errorOf(missing)).code).toBe("names_changed");
    const stale = await send(op, { ...args, shareNames: STALE });
    expect((await errorOf(stale)).code).toBe("names_changed");
    expect(fake.spawns).toEqual([]);

    const list = await names(op, args);
    expect(list.private).toBe(true);
    const shareNames = await openWebNamesDigest(list.names);
    expect((await send(op, { ...args, shareNames })).status).toBe(202);
    expect(fake.spawns[0]?.args).toContain(`--share-names=${shareNames}`);
  });

  it("can be kept private one by one, and the digest covers the others only", async () => {
    const { names: list } = await names("revise", { note: "More" });
    const keepPrivate = ["compute", "vpc-basics"];
    const shareNames = await openWebNamesDigest(sharedNames(list, keepPrivate));
    expect((await send("revise", { note: "More", shareNames })).status).toBe(409);
    const response = await send("revise", { note: "More", shareNames, keepPrivate });
    expect(response.status).toBe(202);
    expect(fake.spawns[0]?.args).toEqual(
      expect.arrayContaining(["--keep-private=compute", "--keep-private=vpc-basics"]),
    );
  });

  it("hold only the topics that go deeper", async () => {
    const topics = ({ names: list }: OpenWeb) =>
      new Set(list.flatMap(({ kind, chapter }) => (kind === "topic" ? [chapter] : [])));
    expect(topics(await names("revise", { deepen: { tracks: ["compute"] } }))).toEqual(
      new Set(["compute"]),
    );
    expect(topics(await names("revise", { note: "x", deepen: { tracks: ["compute"] } }))).toEqual(
      new Set(["compute", "networking"]),
    );
  });

  it("aren't asked for without the open web", async () => {
    expect(await names("revise", { note: "More", noResearch: true })).toEqual({
      private: false,
      names: [],
    });
    expect((await send("revise", { note: "More", noResearch: true })).status).toBe(202);
  });

  it("aren't asked for in a course that only has web sources", async () => {
    const rig = await spanish();
    expect((await send("revise", { note: "Add a chapter" }, { rig })).status).toBe(202);
  });

  it("aren't asked for while the plan isn't approved", async () => {
    await edit("curriculum.yaml", (text) => text.replace("status: approved", "status: proposed"));
    expect((await send("revise", { note: "Shorter" })).status).toBe(202);
  });

  it("names nothing for a depth that can't be planned, and says why when it is asked for", async () => {
    const deepen = { tracks: ["networking"], to: "L1" };
    expect((await names("revise", { deepen })).names).toEqual([]);
    const response = await send("revise", { deepen });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "plan_edit_refused",
      issues: [{ path: "args.deepen", code: "plan.depth.covered" }],
    });
    expect(fake.spawns).toEqual([]);
  });

  it("aren't listed for another request, an unknown course or a stranger", async () => {
    const path = `/api/rigs/${uuid}/open-web-names`;
    const body = { op: "revise", args: { note: "More" } };
    expect((await call(path, { op: "author", args: { level: "L0" } })).status).toBe(422);
    expect((await call(path, { ...body, extra: 1 })).status).toBe(422);
    expect((await call("/api/rigs/nothing/open-web-names", body)).status).toBe(404);
    expect((await call(path, body, { authorization: undefined })).status).toBe(401);
    expect((await call(path, body, { origin: "http://other.invalid" })).status).toBe(403);
  });
});

describe("requests that are refused as they are", () => {
  const edits = (edit: unknown) => ({ edits: [edit] });
  const page = (url: string) => edits({ type: "add-page", topic: "vpc-basics", url });

  it.each([
    ["a path as a chapter", "revise", { deepen: { tracks: ["../../rig.yaml"] } }, 422],
    ["a flag as a name to keep", "revise", { note: "x", keepPrivate: ["--in=x"] }, 422],
    ["neither a note nor chapters", "revise", { noResearch: true }, 422],
    ["a note over 2,000 characters", "revise", { note: "a".repeat(2001) }, 422],
    ["text as a digest", "refresh", { expect: "yes" }, 422],
    ["an unknown edit", "plan-edit", edits({ type: "rename-chapter", chapter: "compute" }), 422],
    ["learn-rig's own edit", "plan-edit", edits({ type: "deepen", tracks: ["compute"] }), 422],
    ["a local address", "plan-edit", page("http://127.0.0.1/a"), 409],
    ["a file as a page", "plan-edit", page("file:///C:/notes.md"), 409],
    ["an MCP address", "plan-edit", page("mcp://aws-docs/vpc"), 409],
    [
      "a site with another scheme",
      "plan-edit",
      edits({ type: "allow-site", site: "http://example.org" }),
      409,
    ],
    [
      "a site with a port",
      "plan-edit",
      edits({ type: "allow-site", site: "example.org:8080" }),
      409,
    ],
  ])("%s", async (_name, op, args, status) => {
    expect((await send(op, args)).status).toBe(status);
    expect(fake.spawns).toEqual([]);
  });

  it("without the token or from another site", async () => {
    const args = { deepen: { tracks: ["compute"] }, noResearch: true };
    expect((await send("revise", args, { authorization: undefined })).status).toBe(401);
    expect((await send("revise", args, { origin: "http://other.invalid" })).status).toBe(403);
    expect(fake.spawns).toEqual([]);
  });

  it("and neither notes nor names reach the server's log", async () => {
    const note = "My secret reason";
    await names("revise", { note });
    await send("revise", { note });
    await send("revise", { note, noResearch: true });
    await plan();
    const logged = JSON.stringify(Object.values(logger).map((log) => log.mock.calls));
    expect(logged).not.toContain("secret");
    for (const { name } of openWebNames(loaded(), { for: "outline" }))
      expect(logged).not.toContain(name);
  });
});

describe("the plan of a course that changes", () => {
  it("without waiting changes", async () => {
    const { update, openWeb, siteRequests } = await plan();
    expect(update).toBeNull();
    expect(openWeb).toEqual({
      private: true,
      names: openWebNames(loaded(), { for: "outline" }),
    });
    expect(siteRequests).toEqual([
      expect.objectContaining({
        target: expect.objectContaining({ type: "site", host: "aws.amazon.com" }),
      }),
    ]);
  });

  it("with an update that waits", async () => {
    await withUpdate();
    const { update, openWeb } = await plan();
    expect(update).toMatchObject({ problems: [] });
    expect(JSON.stringify(update)).toContain("Identity policies");
    expect(openWeb.names).toContainEqual(expect.objectContaining({ id: "identity-policies" }));
  });

  it("with an update that no longer applies", async () => {
    await withUpdate();
    await edit("curriculum.yaml", (text) =>
      text.replace("afterTrack: networking", "afterTrack: gone"),
    );
    const { update } = await plan();
    expect(update?.problems).not.toEqual([]);
  });

  it("with a site that a lesson of the newest build asked for and wasn't written", async () => {
    const id = "01ARZ3NDEKTSV4RRFFQ69G5FAY";
    await new LogWriter(context.home, id).add(
      jobStart("build", uuid),
      {
        type: "part_end",
        part: "l1-networking",
        index: 1,
        of: 3,
        status: "incomplete",
        done: 0,
        total: 1,
        jobs: [],
        failed: [
          {
            scope: "node:subnets-and-routing/L1",
            node: "subnets-and-routing",
            level: "L1",
            code: "gates",
            message: "",
            siteRequests: [{ site: "new.example.org", reason: "Has the numbers" }],
          },
        ],
        skipped: [],
        costUsd: 0,
      },
      jobEnd(),
    );
    const { siteRequests } = await plan();
    const asked = siteRequests.find(
      ({ target }) => target.type === "site" && target.host === "new.example.org",
    );
    expect(asked).toMatchObject({
      state: "open",
      lessons: [
        { node: "subnets-and-routing", level: "L1", written: false, reason: "Has the numbers" },
      ],
    });
  });
});
