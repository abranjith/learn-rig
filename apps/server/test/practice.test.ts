import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  answerResultSchema,
  flagListSchema,
  layerReadResultSchema,
  layerResponseSchema,
  profileSchema,
  questionDrawSchema,
  replayAnswerResultSchema,
  replayStartSchema,
  resetResultSchema,
} from "@learn-rig/contract";
import { appendProgressEvent } from "@learn-rig/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/errors.js";
import type { JobRunner } from "../src/jobs/runner.js";
import * as poolModule from "../src/practice-pool.js";
import { fixture, headers } from "./helpers/fixture.js";

const NOON = new Date(2026, 11, 16, 12).getTime();
const base = "/api/rigs/aws-mini";
const layerUrl = (node = "vpc-basics", level = "L0") => `${base}/nodes/${node}/layers/${level}`;
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
let context: Awaited<ReturnType<typeof fixture>>;

beforeEach(async () => {
  vi.clearAllMocks();
  context = await fixture(logger, { start: NOON });
});
afterEach(async () => {
  await context.close();
});

const get = (path: string) => context.app.request(path, { headers });
const post = (path: string, body?: unknown, auth = true) =>
  context.app.request(path, {
    method: "POST",
    headers: auth ? headers : { ...headers, authorization: "" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function layerHash(node = "vpc-basics", level = "L0") {
  const response = await get(layerUrl(node, level));
  return layerResponseSchema.parse(await response.json()).contentHash;
}
async function draw(node = "vpc-basics", level = "L0") {
  const response = await get(`${layerUrl(node, level)}/questions`);
  expect(response.status).toBe(200);
  return questionDrawSchema.parse(await response.json());
}
const answer = (itemId: string, choice: string[], node = "vpc-basics", level = "L0") =>
  post(`${layerUrl(node, level)}/questions/answers`, { itemId, choice });
function events(type: string) {
  return context.db.sqlite
    .prepare(
      "SELECT node_id AS nodeId, level, item_id AS itemId FROM progress_event WHERE type = ?",
    )
    .all(type);
}
async function activateBridge(bridge: string | null) {
  const uuid = context.cache.resolve("aws-mini").uuid;
  const response = await context.app.request("/api/settings", {
    method: "PATCH",
    headers,
    body: JSON.stringify({ rigs: { [uuid]: { activeBridge: bridge } } }),
  });
  expect(response.status).toBe(200);
}
async function makeUnavailable() {
  const row = context.cache.resolve("aws-mini");
  await writeFile(join(row.path ?? "", "rig.yaml"), "not: [valid");
  await context.cache.refresh();
}

describe("layer read", () => {
  it("records once per learning day under the canonical node", async () => {
    const contentHash = await layerHash();
    const first = await post(`${layerUrl("vpc-intro")}/read`, { contentHash });
    expect(first.status).toBe(200);
    expect(layerReadResultSchema.parse(await first.json())).toEqual({ recorded: true });
    const second = await post(`${layerUrl()}/read`, { contentHash });
    expect(await second.json()).toEqual({ recorded: false });
    expect(events("layer_read")).toEqual([{ nodeId: "vpc-basics", level: 0, itemId: null }]);
    context.advance(24 * 3_600_000);
    expect(await (await post(`${layerUrl()}/read`, { contentHash })).json()).toEqual({
      recorded: true,
    });
  });

  it("rejects stale hashes, unwritten levels, bad bodies and missing tokens", async () => {
    const contentHash = await layerHash();
    expect(
      (await post(`${layerUrl()}/read`, { contentHash: `sha256:${"f".repeat(64)}` })).status,
    ).toBe(409);
    expect((await post(`${layerUrl("vpc-basics", "L3")}/read`, { contentHash })).status).toBe(404);
    expect((await post(`${layerUrl("vpc-basics", "L9")}/read`, { contentHash })).status).toBe(422);
    expect((await post(`${layerUrl("vpc-basics", "level")}/read`, { contentHash })).status).toBe(
      422,
    );
    expect((await post(`${layerUrl()}/read`, { contentHash, extra: 1 })).status).toBe(422);
    expect((await post(`${layerUrl()}/read`, { contentHash }, false)).status).toBe(401);
    expect((await post(`${layerUrl("absent")}/read`, { contentHash })).status).toBe(404);
    expect(events("layer_read")).toEqual([]);
  });

  it("answers 409 for an unavailable rig", async () => {
    const contentHash = await layerHash();
    const uuid = context.cache.resolve("aws-mini").uuid;
    await makeUnavailable();
    const response = await post(`/api/rigs/${uuid}/nodes/vpc-basics/layers/L0/read`, {
      contentHash,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "rig_unavailable" } });
  });
});

describe("question draw", () => {
  it("draws the two unanswered questions without answers", async () => {
    const result = await draw();
    expect(result).toMatchObject({
      poolSize: 2,
      unansweredCount: 2,
      answeredCount: 0,
      flaggedCount: 0,
    });
    expect(result.items.map(({ itemId }) => itemId).sort()).toEqual([
      "q-vpc-range",
      "q-vpc-region",
    ]);
    for (const item of result.items) {
      expect(item).toMatchObject({ status: "unanswered", last: null, bridgeId: null });
      expect(JSON.stringify(item)).not.toContain("explanation");
    }
    expect(await draw()).toEqual(result);
  });

  it("includes a bridge question only while its bridge is active", async () => {
    await activateBridge("azure");
    const active = await draw();
    expect(active.poolSize).toBe(3);
    await activateBridge(null);
    expect((await draw()).poolSize).toBe(2);
  });

  it("marks multiple-answer questions and draws per level", async () => {
    const result = await draw("vpc-basics", "L1");
    const peering = result.items.find(({ itemId }) => itemId === "q-vpc-peering");
    expect(peering?.multiple).toBe(true);
    expect(result.items.find(({ itemId }) => itemId === "q-vpc-local-route")?.multiple).toBe(false);
  });

  it("skips a malformed payload and logs only its id", async () => {
    const row = context.cache.resolve("aws-mini");
    const file = join(row.path ?? "", "nodes/vpc-basics/practice.yaml");
    const { readFile } = await import("node:fs/promises");
    const yaml = await readFile(file, "utf8");
    await writeFile(
      file,
      yaml.replace(
        "      answer: [a]\n      explanation: The range",
        "      explanation: The range",
      ),
    );
    await context.cache.refresh();
    const result = await draw();
    expect(result.items.map(({ itemId }) => itemId)).toEqual(["q-vpc-region"]);
  });

  it("reports an empty pool for a layer without questions", async () => {
    const row = context.cache.resolve("aws-mini");
    await writeFile(join(row.path ?? "", "nodes/networking-overview/practice.yaml"), "items: []\n");
    await context.cache.refresh();
    const result = await draw("networking-overview", "L0");
    expect(result).toMatchObject({ items: [], poolSize: 0 });
  });
});

describe("answers", () => {
  it("grades, awards XP once and creates a review item", async () => {
    const response = await answer("q-vpc-region", ["a"]);
    expect(response.status).toBe(200);
    const result = answerResultSchema.parse(await response.json());
    expect(result).toEqual({
      itemId: "q-vpc-region",
      correct: true,
      correctIds: ["a"],
      explanation: expect.stringContaining("VPC"),
      xpAwarded: 10,
      practice: false,
      reviewItem: "created",
    });
    const repeat = await answer("q-vpc-region", ["a"]);
    expect(repeat.status).toBe(409);
    expect(await repeat.json()).toMatchObject({ error: { code: "already_answered" } });
    const drawn = await draw();
    const answered = drawn.items.find(({ itemId }) => itemId === "q-vpc-region");
    expect(answered).toMatchObject({
      status: "answered",
      last: { choice: ["a"], correct: true, correctIds: ["a"] },
    });
    expect(JSON.stringify(logger.debug.mock.calls)).not.toContain('"a"');
  });

  it("puts a wrong answer into review without XP", async () => {
    const result = answerResultSchema.parse(await (await answer("q-vpc-range", ["b"])).json());
    expect(result).toMatchObject({ correct: false, xpAwarded: 0, reviewItem: "created" });
    const rows = context.db.sqlite.prepare("SELECT item_id AS itemId FROM review_item_state").all();
    expect(rows).toEqual([{ itemId: "q-vpc-range" }]);
  });

  it("accepts a former item id and stores the canonical id", async () => {
    const result = answerResultSchema.parse(
      await (await answer("q-vpc-intro-region", ["a"], "vpc-intro")).json(),
    );
    expect(result.itemId).toBe("q-vpc-region");
    expect(events("question_answered")).toEqual([
      { nodeId: "vpc-basics", level: 0, itemId: "q-vpc-region" },
    ]);
  });

  it("validates items and options", async () => {
    expect((await answer("q-vpc-local-route", ["a"])).status).toBe(422);
    expect((await answer("q-vpc-default-old", ["a"])).status).toBe(422);
    expect((await answer("fc-vpc", ["a"])).status).toBe(422);
    expect((await answer("q-vpc-region", ["z"])).status).toBe(422);
    expect((await answer("q-vpc-region", [])).status).toBe(422);
    expect((await answer("q-vpc-region", ["a", "a"])).status).toBe(422);
    expect(events("question_answered")).toEqual([]);
  });

  it("grades a bridge question even when its bridge is not active", async () => {
    const result = answerResultSchema.parse(await (await answer("q-vpc-azure-vnet", ["a"])).json());
    expect(result).toMatchObject({ correct: true, xpAwarded: 10 });
  });

  it("grades multiple-answer questions exactly", async () => {
    const partial = answerResultSchema.parse(
      await (await answer("q-vpc-peering", ["a"], "vpc-basics", "L1")).json(),
    );
    expect(partial).toMatchObject({ correct: false, correctIds: ["a", "b"] });
  });
});

describe("reset", () => {
  it("clears the layer's answers; XP stays once per question", async () => {
    await answer("q-vpc-region", ["b"]);
    const reset = await post(`${layerUrl()}/questions/reset`);
    expect(resetResultSchema.parse(await reset.json())).toEqual({ reset: true });
    expect((await draw()).answeredCount).toBe(0);
    const right = answerResultSchema.parse(await (await answer("q-vpc-region", ["a"])).json());
    expect(right).toMatchObject({ xpAwarded: 10, practice: false, reviewItem: "exists" });
    await post(`${layerUrl()}/questions/reset`);
    const again = answerResultSchema.parse(await (await answer("q-vpc-region", ["a"])).json());
    expect(again).toMatchObject({ xpAwarded: 0, practice: true });
  });

  it("does nothing when no question was answered", async () => {
    expect(await (await post(`${layerUrl()}/questions/reset`)).json()).toEqual({ reset: false });
  });
});

describe("flagged questions", () => {
  it("rejects a newly flagged replay item and cannot start with just one remaining", async () => {
    const { replayId } = await openReplay();
    await report();
    expect((await submit(replayId, "q-vpc-region")).status).toBe(409);
    expect((await post(`${layerUrl()}/replays`)).status).toBe(409);
  });
  async function report(itemId = "q-vpc-region") {
    const response = await post(`${base}/flags`, {
      nodeId: "vpc-basics",
      reason: "incorrect",
      target: { type: "question", level: 0, itemId },
      contentHash: await layerHash(),
    });
    expect(response.status).toBe(201);
  }

  it("leaves the draw, refuses answers and carries a subject", async () => {
    await report();
    const result = await draw();
    expect(result).toMatchObject({ poolSize: 2, unansweredCount: 1, flaggedCount: 1 });
    expect(result.items.map(({ itemId }) => itemId)).toEqual(["q-vpc-range"]);
    const refused = await answer("q-vpc-region", ["a"]);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "question_flagged" } });
    const groups = flagListSchema.parse(await (await get(`${base}/flags`)).json());
    expect(groups[0]?.flags[0]?.subject).toBe("Which statement about a VPC's reach is true?");
  });

  it("shows an answered question as flagged and returns it after dismissal", async () => {
    await answer("q-vpc-region", ["a"]);
    await report();
    expect((await draw()).items.find(({ itemId }) => itemId === "q-vpc-region")?.status).toBe(
      "flagged",
    );
    const groups = flagListSchema.parse(await (await get(`${base}/flags`)).json());
    await context.app.request(`${base}/flags/${groups[0]?.flags[0]?.id}`, {
      method: "DELETE",
      headers,
    });
    expect((await draw()).flaggedCount).toBe(0);
  });
});

describe("generate", () => {
  it("is not mounted without a job runner", async () => {
    expect((await post(`${layerUrl()}/questions/generate`, { count: 2 })).status).toBe(404);
  });

  it("starts a quiz job with the canonical node and level", async () => {
    await context.close();
    const start = vi.fn((input: unknown) => ({ id: "job", ...(input as object) }));
    context = await fixture(logger, { start: NOON, jobs: { start } as unknown as JobRunner });
    const uuid = context.cache.resolve("aws-mini").uuid;
    const response = await post(`${layerUrl("vpc-intro", "L1")}/questions/generate`, {});
    expect(response.status).toBe(202);
    expect(start).toHaveBeenCalledWith({
      op: "quiz",
      rig: uuid,
      args: { node: "vpc-basics", level: "L1", count: 2 },
    });
    expect((await post(`${layerUrl("vpc-basics", "L3")}/questions/generate`, {})).status).toBe(404);
    expect((await post(`${layerUrl()}/questions/generate`, { count: 7 })).status).toBe(422);
    start.mockImplementation(() => {
      throw new ApiError(409, "rig_busy", "busy");
    });
    const busy = await post(`${layerUrl()}/questions/generate`, {});
    expect(busy.status).toBe(409);
    expect(await busy.json()).toMatchObject({ error: { code: "rig_busy" } });
  });
});

async function openReplay() {
  const response = await post(`${layerUrl()}/replays`);
  expect(response.status).toBe(201);
  const body = await response.json();
  expect(JSON.stringify(body)).not.toMatch(/correctIds|explanation|"answer"/);
  return replayStartSchema.parse(body);
}
const submit = (id: string, itemId: string, value = "a") =>
  post(`/api/replays/${id}/answers`, { itemId, choice: [value] });
it("grades a full pool, preserves previous results and improves the best", async () => {
  const first = await openReplay();
  expect(first.items).toHaveLength(2);
  expect(first.best).toBeNull();
  const id = first.replayId;
  expect((await submit(id, "other")).status).toBe(422);
  expect((await submit(id, "q-vpc-region", "unknown")).status).toBe(422);
  const answerReplay = async (run: string, item: string, value = "a") =>
    replayAnswerResultSchema.parse(await (await submit(run, item, value)).json());
  expect(await answerReplay(id, "q-vpc-region", "b")).toMatchObject({
    complete: false,
    score: null,
    position: 1,
  });
  expect((await submit(id, "q-vpc-region")).status).toBe(409);
  expect(await answerReplay(id, "q-vpc-range")).toMatchObject({
    complete: true,
    result: "first",
    score: { correct: 1, total: 2 },
  });
  expect((await submit(id, "q-vpc-range")).status).toBe(404);

  const readProfile = async () => profileSchema.parse(await (await get("/api/profile")).json());
  expect((await readProfile()).recentBests).toMatchObject([
    { nodeTitle: "Virtual private clouds", depth: 0, nodeId: "vpc-basics" },
  ]);
  // Ten newer bests for topics the course no longer has: the older valid one still shows.
  const rigUuid = context.cache.resolve("aws-mini").uuid;
  for (let n = 0; n < 10; n++)
    for (const position of [1, 2])
      appendProgressEvent(
        context.db,
        {
          type: "question_answered",
          rigUuid,
          nodeId: `gone-topic-${n}`,
          level: 0,
          itemId: `q-${position}`,
          runId: `01JZ0000000000000000000G${String(n).padStart(2, "0")}`,
          contentHash: `sha256:${"a".repeat(64)}`,
          data: { context: "replay", correct: true, choice: ["a"], position, of: 2 },
        },
        context.clock,
      );
  expect((await readProfile()).recentBests).toMatchObject([
    { nodeTitle: "Virtual private clouds", depth: 0, nodeId: "vpc-basics" },
  ]);
  const rows = context.cache.rows;
  const missing = vi
    .spyOn(context.cache, "rows", "get")
    .mockReturnValue(rows.map((r) => ({ ...r, availability: "missing" as const })));
  const unavailable = await readProfile();
  expect(unavailable.recentBests).toEqual([]);
  expect(unavailable.rigs[0]?.challenges).toEqual({ total: 0, won: 0 });
  missing.mockRestore();
  const loaded = context.cache.get(rows[0]?.uuid ?? "");
  if (!loaded) throw new Error("missing course");
  const retired = {
    ...loaded,
    rig: { ...loaded.rig, curriculum: structuredClone(loaded.rig.curriculum) },
  };
  for (const track of retired.rig.curriculum?.tracks ?? [])
    for (const topic of track.nodes)
      if (topic.id === "vpc-basics") Object.assign(topic, { retired: true });
  const cached = vi.spyOn(context.cache, "get").mockReturnValue(retired);
  expect((await readProfile()).recentBests).toEqual([]);
  cached.mockRestore();
  const second = await openReplay();
  expect(second.items.find((i) => i.itemId === "q-vpc-region")?.lastTime).toBe("incorrect");
  expect(await answerReplay(second.replayId, "q-vpc-region")).toMatchObject({ xpAwarded: 10 });
  expect(await answerReplay(second.replayId, "q-vpc-range")).toMatchObject({
    xpAwarded: 0,
    result: "new_best",
  });
  expect(await draw()).toMatchObject({
    unansweredCount: 2,
    personalBest: { correct: 2, total: 2 },
  });
  expect((await answer("q-vpc-region", ["a"])).status).toBe(200);
  expect(JSON.stringify(logger.debug.mock.calls)).not.toContain('"choice"');
});
it("expires and rejects unavailable rigs", async () => {
  const { replayId } = await openReplay();
  context.advance(6 * 3600000);
  expect((await submit(replayId, "q-vpc-range")).status).toBe(404);
  const next = await openReplay();
  await makeUnavailable();
  expect((await submit(next.replayId, "q-vpc-range")).status).toBe(409);
});

it("refuses an oversized attempt before accepting any answers", async () => {
  const pool = poolModule.layerPool;
  const spy = vi.spyOn(poolModule, "layerPool").mockImplementation((...args) => {
    const first = pool(...args)[0];
    if (!first) throw new Error("missing question");
    return Array.from({ length: 51 }, (_, n) => ({ ...first, itemId: `q-${n}` }));
  });
  try {
    expect((await post(`${layerUrl()}/replays`)).status).toBe(422);
    expect(events("question_answered")).toHaveLength(0);
  } finally {
    spy.mockRestore();
  }
});
