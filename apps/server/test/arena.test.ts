import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  apiErrorSchema,
  arenaSchema,
  type GradeOutcome,
  type GradeResult,
  profileSchema,
  rigMasterySchema,
  scenarioDetailSchema,
  submissionSchema,
} from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { type ArenaGrading, createArenaGrading } from "../src/arena/grading.js";
import { JobRunner } from "../src/jobs/runner.js";
import { copyRig, fixture, headers, host, token } from "./helpers/fixture.js";
import { NOON } from "./helpers/practice.js";
import { fakePty } from "./helpers/pty.js";

const SCENARIO = "sc-three-tier-network";
const RIG = "/api/rigs/aws-mini";
const SECTIONS = { layout: "SECRET one vpc", routing: "SECRET nat", failure: "SECRET zones" };
const PROPS = ["private-tiers", "public-lb", "two-zones", "egress"] as const;

let context: Awaited<ReturnType<typeof fixture>>;
let fake: ReturnType<typeof fakePty>;
let jobs: JobRunner;
let grading: ArenaGrading;
let app: ReturnType<typeof createApp>;
let warn: ReturnType<typeof vi.fn<(...args: unknown[]) => void>>;

beforeEach(async () => {
  context = await fixture(undefined, { start: NOON });
  await copyRig("swimming-mini", join(context.home.library.path, "swim"));
  await context.cache.refresh();
  fake = fakePty();
  warn = vi.fn<(...args: unknown[]) => void>();
  const logger = {
    debug: vi.fn<(...args: unknown[]) => void>(),
    warn,
    error: vi.fn<(...args: unknown[]) => void>(),
  };
  let id = 0;
  const newJobId = () => `01ARZ3NDEKTSV4RRFFQ69G5F${String(++id).padStart(2, "0")}`;
  jobs = new JobRunner({
    db: context.db,
    home: context.home,
    clock: context.clock,
    pty: fake.pty,
    rigCommand: { file: process.execPath, args: ["rig-entry.js"] },
    newJobId,
    findRig: (uuid) => context.cache.rows.find((row) => row.uuid === uuid),
    refresh: async () => {},
    logger,
    onFinish: (job, request) => grading.onJobFinish(job, request),
  });
  grading = createArenaGrading({
    db: context.db,
    home: context.home,
    jobs,
    clock: context.clock,
    logger,
    newJobId,
  });
  app = createApp({
    token,
    port: 7317,
    logger,
    jobs,
    services: {
      db: context.db,
      home: context.home,
      cache: context.cache,
      clock: context.clock,
      reconcile: async () => ({ imported: 0 }),
      arena: grading,
    },
  });
});
afterEach(async () => {
  for (const { terminal } of fake.spawns) terminal.exit(1);
  await jobs.stopAll();
  await context.close();
});

const get = (path: string) => app.request(path, { headers });
const post = (path: string, body?: unknown) =>
  app.request(path, {
    method: "POST",
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (response: Response | Promise<Response>) => (await response).json();
const errorCode = async (response: Response | Promise<Response>) =>
  apiErrorSchema.parse(await json(response)).error.code;

const profile = async () => profileSchema.parse(await json(get("/api/profile")));
const arena = async (rig = RIG) => arenaSchema.parse(await json(get(`${rig}/arena`)));
const detail = async (id = SCENARIO) =>
  scenarioDetailSchema.parse(await json(get(`${RIG}/scenarios/${id}`)));
const submission = async (id: number) =>
  submissionSchema.parse(await json(get(`${RIG}/submissions/${id}`)));

async function contentHash() {
  return (await detail()).contentHash;
}

/** A grade for the aws-mini scenario with the given properties met. */
function gradeFor(
  met: readonly string[],
  hash: string,
  {
    round = 1,
    carried = [] as readonly string[],
  }: { round?: 1 | 2; carried?: readonly string[] } = {},
): GradeResult {
  const dims = [
    {
      id: "isolation",
      label: "Isolation",
      props: [
        ["private-tiers", 2],
        ["public-lb", 1],
      ],
    },
    { id: "resilience", label: "Resilience", props: [["two-zones", 2]] },
    { id: "routing", label: "Routing", props: [["egress", 1]] },
  ] as const;
  const dimensions = dims.map((d) => {
    const properties = d.props.map(([id, points]) => ({
      id,
      text: `RUBRIC ${id}`,
      points,
      met: met.includes(id),
      carried: carried.includes(id),
      evidence: [],
    }));
    const score = properties.filter((p) => p.met).reduce((s, p) => s + p.points, 0);
    return {
      id: d.id,
      label: d.label,
      score,
      maxScore: properties.reduce((s, p) => s + p.points, 0),
      properties,
    };
  });
  const score = dimensions.reduce((s, d) => s + d.score, 0);
  return {
    version: 1,
    scenario: { id: SCENARIO, contentHash: hash },
    round,
    dimensions,
    score,
    maxScore: 6,
    passPoints: 4,
    passed: score >= 4,
    summary: "A clear design.",
    gaps: [],
    followUps:
      round === 1
        ? [
            { n: 1, question: "How do updates reach the servers?", properties: ["egress"] },
            { n: 2, question: "What is public?", properties: ["public-lb"] },
          ]
        : [],
    grader: { opVersion: "1.0.0", agent: "claude-code", agentVersion: "2", model: "agent-default" },
  };
}

/** Plays the grade process of the last started job: writes the outcome, then exits. */
async function finishLastJob(outcome: GradeOutcome | undefined) {
  const spawn = fake.spawns.at(-1);
  if (spawn === undefined) throw new Error("no job");
  const flag = spawn.args.find((arg) => arg.startsWith("--out="));
  const jobId = spawn.args.find((arg) => arg.startsWith("--job-id="))?.slice("--job-id=".length);
  if (flag === undefined || jobId === undefined) throw new Error("not a grade job");
  if (outcome !== undefined) await writeFile(flag.slice("--out=".length), JSON.stringify(outcome));
  const done = new Promise<void>((resolve) => {
    jobs.subscribe(jobId, (message) => {
      if (message.type === "status") resolve();
    });
  });
  spawn.terminal.exit(outcome?.ok === false ? 1 : 0);
  await done;
}

async function submit(sections: Record<string, string> = SECTIONS) {
  const response = await post(`${RIG}/scenarios/${SCENARIO}/submissions`, { sections });
  expect(response.status).toBe(202);
  return submissionSchema.parse(await response.json());
}

async function readLayer(node: string) {
  const layer = `${RIG}/nodes/${node}/layers/L0`;
  const { contentHash: hash } = (await json(get(layer))) as { contentHash: string };
  expect((await post(`${layer}/read`, { contentHash: hash })).status).toBe(200);
}

describe("the arena list", () => {
  it("lists every track's boss and scenarios in curriculum order, with counts", async () => {
    const result = await arena();
    expect(result.mentor.name).toBeTruthy();
    expect(result.tracks.map(({ trackId, boss }) => [trackId, boss.nodeId])).toEqual([
      ["networking", "networking-boss"],
      ["compute", "compute-boss"],
    ]);
    expect(result.tracks[0]?.scenarios).toEqual([
      {
        id: SCENARIO,
        title: "A three-tier network for a payments API",
        maxScore: 6,
        passPoints: 4,
        status: "new",
        attempts: 0,
      },
    ]);
    expect(result.tracks[0]?.boss.mastery).toBe("unseen");
    expect(result.counts).toEqual({ bosses: 2, passed: 0 });
    expect((await profile()).rigs.find((r) => r.humanId === "aws-mini")?.challenges).toEqual({
      total: 2,
      won: 0,
    });
    expect((await profile()).rigs.find((r) => r.humanId === "swimming-mini")?.challenges).toEqual({
      total: 1,
      won: 0,
    });
    const swim = await arena("/api/rigs/swimming-mini");
    expect(swim.tracks.map(({ boss }) => boss.nodeId)).toEqual(["breathing-boss"]);
  });

  it("shows grading, then passed with the best score", async () => {
    const hash = await contentHash();
    const first = await submit();
    expect((await arena()).tracks[0]?.scenarios[0]?.status).toBe("grading");
    await finishLastJob({ ok: true, result: gradeFor(["private-tiers"], hash) });
    expect((await arena()).tracks[0]?.scenarios[0]).toMatchObject({
      status: "in_progress",
      best: { score: 2, maxScore: 6 },
      attempts: 1,
    });
    expect((await post(`${RIG}/submissions/${first.id}/finish`)).status).toBe(200);
    expect((await arena()).tracks[0]?.scenarios[0]?.status).toBe("not_passed");
    await submit();
    await finishLastJob({ ok: true, result: gradeFor([...PROPS], hash) });
    const result = await arena();
    expect(result.tracks[0]?.scenarios[0]).toMatchObject({
      status: "passed",
      best: { score: 6, maxScore: 6 },
      attempts: 2,
    });
    expect(result.counts).toEqual({ bosses: 2, passed: 1 });
    expect((await profile()).rigs.find((r) => r.humanId === "aws-mini")?.challenges).toEqual({
      total: 2,
      won: 1,
    });
  });

  it("answers 404 for an unknown rig", async () => {
    expect((await get("/api/rigs/absent/arena")).status).toBe(404);
  });
});

describe("scenario detail", () => {
  it("hides the rubric and the reference until an attempt is final", async () => {
    const before = await detail();
    expect(before).toMatchObject({
      id: SCENARIO,
      nodeId: "networking-boss",
      trackId: "networking",
      maxScore: 6,
      passPoints: 4,
      retired: false,
      revealed: false,
      attempts: [],
    });
    expect(before.template.map(({ id }) => id)).toEqual(["layout", "routing", "failure"]);
    expect(before.dimensions).toEqual([
      { id: "isolation", label: "Isolation", maxScore: 3 },
      { id: "resilience", label: "Resilience", maxScore: 2 },
      { id: "routing", label: "Routing", maxScore: 1 },
    ]);
    expect(before).not.toHaveProperty("rubric");
    expect(before).not.toHaveProperty("reference");
    expect(JSON.stringify(before)).not.toContain("private subnets");

    const started = await submit();
    await finishLastJob({ ok: true, result: gradeFor(["two-zones"], before.contentHash) });
    expect((await detail()).revealed).toBe(false);
    await post(`${RIG}/submissions/${started.id}/finish`);
    const after = await detail();
    expect(after.revealed).toBe(true);
    expect(after.rubric?.dimensions[0]?.properties[0]?.text).toContain("private subnets");
    expect(after.reference).toContain("NAT gateway");
    expect(after.attempts).toEqual([
      expect.objectContaining({
        id: started.id,
        state: "final",
        score: 2,
        passed: false,
        current: true,
      }),
    ]);
  });

  it("answers 404 for an unknown scenario or a non-scenario item", async () => {
    expect((await get(`${RIG}/scenarios/sc-nope`)).status).toBe(404);
    expect((await get(`${RIG}/scenarios/q-vpc-region`)).status).toBe(404);
  });
});

describe("the full flow", () => {
  it("grades round 1, takes follow-up answers, grades round 2 and earns XP once", async () => {
    const hash = await contentHash();
    await readLayer("vpc-basics");
    const xpBefore = profileSchema.parse(await json(get("/api/profile"))).summary.xp;

    const started = await submit();
    expect(started).toMatchObject({ state: "grading", current: true, finishedAt: null });
    expect(started.rounds).toEqual([
      expect.objectContaining({ roundNo: 1, status: "grading", firstPass: false }),
    ]);
    expect(started.rounds[0]?.answer).toEqual({ sections: SECTIONS });

    await finishLastJob({ ok: true, result: gradeFor(["private-tiers", "two-zones"], hash) });
    const graded = await submission(started.id);
    expect(graded.state).toBe("awaiting_followup");
    const grade = graded.rounds[0]?.grade;
    expect(grade?.score).toBe(4);
    expect(graded.rounds[0]?.firstPass).toBe(true);
    // Missed property texts stay hidden until the attempt is final (D7).
    const texts = grade?.dimensions.flatMap((d) => d.properties.map((p) => [p.id, p.text]));
    expect(texts).toEqual([
      ["private-tiers", "RUBRIC private-tiers"],
      ["public-lb", null],
      ["two-zones", "RUBRIC two-zones"],
      ["egress", null],
    ]);
    expect(graded).not.toHaveProperty("reference");

    const followUp = await post(`${RIG}/submissions/${started.id}/followup`, {
      answers: [
        { question: 1, text: "SECRET a NAT gateway per zone" },
        { question: 2, text: "SECRET only the load balancer" },
      ],
    });
    expect(followUp.status).toBe(202);
    const round2 = submissionSchema.parse(await followUp.json());
    expect(round2.state).toBe("grading");
    const args = fake.spawns.at(-1)?.args ?? [];
    expect(args.some((arg) => arg.startsWith("--followup="))).toBe(true);
    expect(JSON.stringify(args)).not.toContain("SECRET");

    await finishLastJob({
      ok: true,
      result: gradeFor([...PROPS], hash, { round: 2, carried: ["private-tiers", "two-zones"] }),
    });
    const final = await submission(started.id);
    expect(final.state).toBe("final");
    expect(final.rounds.map((r) => [r.roundNo, r.status, r.firstPass])).toEqual([
      [1, "graded", true],
      [2, "graded", false],
    ]);
    expect(final.reference).toContain("NAT gateway");

    const xpAfter = profileSchema.parse(await json(get("/api/profile"))).summary.xp;
    expect(xpAfter - xpBefore).toBe(50);
    const mastery = rigMasterySchema.parse(await json(get(`${RIG}/mastery`)));
    expect(mastery.nodes).toMatchObject({
      "networking-boss": "applied",
      "vpc-basics": "applied",
      "networking-overview": "unseen",
      "compute-boss": "unseen",
    });
    expect((await arena()).tracks[0]?.boss.mastery).toBe("applied");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("SECRET");
  });

  it("finishes after round 1 and reveals the reference", async () => {
    const hash = await contentHash();
    const started = await submit();
    await finishLastJob({ ok: true, result: gradeFor(["egress"], hash) });
    const finished = await post(`${RIG}/submissions/${started.id}/finish`);
    expect(finished.status).toBe(200);
    const body = submissionSchema.parse(await finished.json());
    expect(body.state).toBe("final");
    expect(body.reference).toContain("NAT gateway");
    expect(body.rounds[0]?.grade?.dimensions[0]?.properties[0]?.text).toBe("RUBRIC private-tiers");
    expect(await errorCode(post(`${RIG}/submissions/${started.id}/finish`))).toBe(
      "not_awaiting_followup",
    );
    expect(
      await errorCode(
        post(`${RIG}/submissions/${started.id}/followup`, {
          answers: [{ question: 1, text: "x" }],
        }),
      ),
    ).toBe("not_awaiting_followup");
  });

  it("refuses follow-up answers to questions that were not asked", async () => {
    const hash = await contentHash();
    const started = await submit();
    await finishLastJob({ ok: true, result: gradeFor([], hash) });
    const response = await post(`${RIG}/submissions/${started.id}/followup`, {
      answers: [{ question: 3, text: "x" }],
    });
    expect(response.status).toBe(422);
    expect(fake.spawns).toHaveLength(1);
  });
});

describe("submit rules", () => {
  it("refuses a section mismatch, a blank or oversized answer and a second submit", async () => {
    const path = `${RIG}/scenarios/${SCENARIO}/submissions`;
    expect((await post(path, { sections: { layout: "a", routing: "b" } })).status).toBe(422);
    expect((await post(path, { sections: { ...SECTIONS, extra: "x" } })).status).toBe(422);
    expect(
      (await post(path, { sections: { layout: " ", routing: "", failure: "\n" } })).status,
    ).toBe(422);
    expect(
      (await post(path, { sections: { layout: "x".repeat(6001), routing: "a", failure: "b" } }))
        .status,
    ).toBe(422);
    expect(fake.spawns).toHaveLength(0);
    await submit();
    const second = await post(path, { sections: SECTIONS });
    expect(second.status).toBe(409);
    expect(apiErrorSchema.parse(await second.json()).error.code).toBe("grading_in_progress");
    expect(fake.spawns).toHaveLength(1);
  });

  it("refuses a retired scenario", async () => {
    const file = join(
      context.home.library.path,
      "paper",
      "nodes",
      "networking-boss",
      "practice.yaml",
    );
    const text = await readFile(file, "utf8");
    await writeFile(
      file,
      text.replace("    role: scenario\n", "    role: scenario\n    retired: true\n"),
    );
    await context.cache.refresh();
    expect((await detail()).retired).toBe(true);
    expect((await arena()).tracks[0]?.scenarios).toEqual([]);
    expect(
      await errorCode(post(`${RIG}/scenarios/${SCENARIO}/submissions`, { sections: SECTIONS })),
    ).toBe("scenario_retired");
  });

  it("counts only playable challenges, the same on the arena and on Journey", async () => {
    const file = join(
      context.home.library.path,
      "paper",
      "nodes",
      "networking-boss",
      "practice.yaml",
    );
    const text = await readFile(file, "utf8");
    await writeFile(
      file,
      text.replace("    role: scenario\n", "    role: scenario\n    retired: true\n"),
    );
    await context.cache.refresh();
    const result = await arena();
    // The chapter still lists its challenge, but with nothing to play it isn't counted.
    expect(result.tracks).toHaveLength(2);
    expect(result.counts).toEqual({ bosses: 1, passed: 0 });
    expect((await profile()).rigs.find((r) => r.humanId === "aws-mini")?.challenges).toEqual({
      total: 1,
      won: 0,
    });
  });

  it("fails the round and answers 409 when the job cannot start", async () => {
    // Four live jobs: one approve per rig, and a grade on each rig's other scenario.
    for (const rig of ["aws-mini", "swimming-mini"]) {
      jobs.start({ op: "approve", rig: context.cache.resolve(rig).uuid, args: {} });
    }
    for (const [rig, id] of [
      [RIG, "sc-web-fleet"],
      ["/api/rigs/swimming-mini", "sc-open-water"],
    ] as const) {
      const { template } = scenarioDetailSchema.parse(await json(get(`${rig}/scenarios/${id}`)));
      const sections = Object.fromEntries(template.map(({ id: key }) => [key, "text"]));
      expect((await post(`${rig}/scenarios/${id}/submissions`, { sections })).status).toBe(202);
    }
    const response = await post(`${RIG}/scenarios/${SCENARIO}/submissions`, { sections: SECTIONS });
    expect(response.status).toBe(409);
    expect(apiErrorSchema.parse(await response.json()).error.code).toBe("too_many_jobs");
    const attempts = (await detail()).attempts;
    expect(attempts).toEqual([expect.objectContaining({ state: "failed" })]);
  });
});

describe("retry and changes", () => {
  it("grades a failed round again", async () => {
    const hash = await contentHash();
    const started = await submit();
    await finishLastJob({
      ok: false,
      error: { code: "agent_failed", message: "the agent stopped" },
    });
    const failed = await submission(started.id);
    expect(failed.state).toBe("failed");
    expect(failed.rounds[0]?.failure).toEqual({
      code: "agent_failed",
      message: "the agent stopped",
    });
    expect(await errorCode(post(`${RIG}/submissions/${started.id}/rounds/2/retry`))).toBe(
      "not_found",
    );

    const retried = await post(`${RIG}/submissions/${started.id}/rounds/1/retry`);
    expect(retried.status).toBe(202);
    expect(submissionSchema.parse(await retried.json()).state).toBe("grading");
    expect(fake.spawns).toHaveLength(2);
    expect(await errorCode(post(`${RIG}/submissions/${started.id}/rounds/1/retry`))).toBe(
      "not_failed",
    );
    await finishLastJob({ ok: true, result: gradeFor([...PROPS], hash) });
    expect((await submission(started.id)).rounds[0]?.status).toBe("graded");
  });

  it("refuses a follow-up or a retry after the scenario text changed", async () => {
    const hash = await contentHash();
    const started = await submit();
    await finishLastJob({ ok: true, result: gradeFor(["private-tiers"], hash) });
    const file = join(
      context.home.library.path,
      "paper",
      "nodes",
      "networking-boss",
      "practice.yaml",
    );
    const text = await readFile(file, "utf8");
    await writeFile(file, text.replace("payments API", "billing API"));
    await context.cache.refresh();
    expect(await contentHash()).not.toBe(hash);
    expect((await submission(started.id)).current).toBe(false);
    expect(
      await errorCode(
        post(`${RIG}/submissions/${started.id}/followup`, {
          answers: [{ question: 1, text: "x" }],
        }),
      ),
    ).toBe("scenario_changed");
    expect((await detail()).attempts[0]?.current).toBe(false);
  });

  it("hides a submission from another rig", async () => {
    const started = await submit();
    expect((await get(`/api/rigs/swimming-mini/submissions/${started.id}`)).status).toBe(404);
    expect((await post(`/api/rigs/swimming-mini/submissions/${started.id}/finish`)).status).toBe(
      404,
    );
    expect((await get(`${RIG}/submissions/999`)).status).toBe(404);
    expect((await get(`${RIG}/submissions/abc`)).status).toBe(422);
  });
});

describe("security", () => {
  it("needs the token and a local origin", async () => {
    const { authorization: _, ...noToken } = headers;
    expect((await app.request(`${RIG}/arena`, { headers: noToken })).status).toBe(401);
    expect(
      (
        await app.request(`${RIG}/scenarios/${SCENARIO}/submissions`, {
          method: "POST",
          headers: { ...headers, origin: "https://example.com" },
          body: JSON.stringify({ sections: SECTIONS }),
        })
      ).status,
    ).toBe(403);
    expect(host).toBe("127.0.0.1:7317");
    expect(fake.spawns).toHaveLength(0);
  });
});
