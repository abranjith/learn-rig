import {
  ratingResultSchema,
  reviewRunSchema,
  runSummarySchema,
  todaySchema,
} from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixture } from "./helpers/fixture.js";
import { NOON, practiceClient } from "./helpers/practice.js";

let context: Awaited<ReturnType<typeof fixture>>;
const api = practiceClient(() => context);
let uuid: string;
beforeEach(async () => {
  context = await fixture(undefined, { start: NOON });
  uuid = context.cache.resolve("aws-mini").uuid;
});
afterEach(async () => {
  await context.close();
});

async function start(body: unknown = {}) {
  const response = await api.post("/api/review-runs", body);
  expect(response.status).toBe(201);
  return reviewRunSchema.parse(await response.json());
}
const rate = (runId: string, body: object) =>
  api.post(`/api/review-runs/${runId}/ratings`, { rigUuid: uuid, ...body });
const finish = (runId: string) => api.post(`/api/review-runs/${runId}/finish`);

async function prepare() {
  await api.read();
  await api.answer("q-vpc-region", ["a"]);
}

describe("start", () => {
  it("answers 409 nothing_due when nothing is due", async () => {
    const response = await api.post("/api/review-runs", {});
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "nothing_due" } });
  });

  it("serves due choice cards without answers, then new flashcards", async () => {
    await prepare();
    const run = await start();
    expect(run.cards.map(({ itemId, kind }) => [itemId, kind])).toEqual([
      ["q-vpc-region", "choice"],
      ["fc-vpc", "flashcard"],
    ]);
    expect(JSON.stringify(run.cards[0])).not.toContain("explanation");
    expect(run.cards[0]).toMatchObject({ nodeId: "vpc-basics", level: 0, multiple: false });
    expect(run.cards[1]).toMatchObject({ front: "What is a VPC?", level: null });
  });

  it("honours the limit and the rig filter, and validates the body", async () => {
    await prepare();
    expect((await start({ limit: 1 })).cards).toHaveLength(1);
    expect((await start({ rig: uuid })).cards).toHaveLength(2);
    expect((await api.post("/api/review-runs", { limit: 0 })).status).toBe(422);
    expect((await api.post("/api/review-runs", { limit: 51 })).status).toBe(422);
    expect((await api.post("/api/review-runs", { other: true })).status).toBe(422);
  });
});

describe("ratings", () => {
  it("grades choice cards, schedules them and refuses a second rating", async () => {
    await prepare();
    const { runId } = await start();
    const response = await rate(runId, { itemId: "q-vpc-region", choice: ["a"] });
    expect(response.status).toBe(200);
    const result = ratingResultSchema.parse(await response.json());
    expect(result).toMatchObject({ rating: 3, correct: true, correctIds: ["a"], xpAwarded: 1 });
    expect(result.dueAt).toBeGreaterThan(NOON);
    const again = await rate(runId, { itemId: "q-vpc-region", choice: ["a"] });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "already_rated" } });
  });

  it("rates a wrong choice Again and a flashcard by the learner's rating", async () => {
    await prepare();
    const { runId } = await start();
    const wrong = ratingResultSchema.parse(
      await api.json(rate(runId, { itemId: "q-vpc-region", choice: ["b"] })),
    );
    expect(wrong).toMatchObject({ rating: 1, correct: false, xpAwarded: 0 });
    const card = ratingResultSchema.parse(
      await api.json(rate(runId, { itemId: "fc-vpc", rating: 4 })),
    );
    expect(card).toMatchObject({ rating: 4 });
    expect(card.correct).toBeUndefined();
    const rows = context.db.sqlite
      .prepare("SELECT item_id AS itemId FROM review_item_state ORDER BY item_id")
      .all();
    expect(rows).toEqual([{ itemId: "fc-vpc" }, { itemId: "q-vpc-region" }]);
  });

  it("validates the run, card and rating input", async () => {
    await prepare();
    const { runId } = await start();
    expect((await rate("01JZZZZZZZZZZZZZZZZZZZZZZZ", { itemId: "fc-vpc", rating: 3 })).status).toBe(
      404,
    );
    expect((await rate("not-a-ulid", { itemId: "fc-vpc", rating: 3 })).status).toBe(422);
    expect((await rate(runId, { itemId: "fc-vpc" })).status).toBe(422);
    expect((await rate(runId, { itemId: "fc-vpc", rating: 5 })).status).toBe(422);
    expect((await rate(runId, { itemId: "q-vpc-region" })).status).toBe(422);
    expect((await rate(runId, { itemId: "q-vpc-region", choice: ["z"] })).status).toBe(422);
    expect((await rate(runId, { itemId: "absent", rating: 3 })).status).toBe(422);
    expect((await rate(runId, { itemId: "q-vpc-default-old", choice: ["a"] })).status).toBe(422);
  });
});

describe("finish", () => {
  it("summarises the run, awards the finishing bonus and closes it", async () => {
    await prepare();
    const { runId } = await start();
    await rate(runId, { itemId: "q-vpc-region", choice: ["a"] });
    await rate(runId, { itemId: "fc-vpc", rating: 1 });
    const response = await finish(runId);
    expect(response.status).toBe(200);
    expect(runSummarySchema.parse(await response.json())).toEqual({
      runId,
      rated: 2,
      recalled: 1,
      xpAwarded: 11,
    });
    expect((await finish(runId)).status).toBe(409);
    const late = await rate(runId, { itemId: "fc-vpc", rating: 3 });
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ error: { code: "run_finished" } });
    const today = todaySchema.parse(await api.json(api.get("/api/today")));
    expect(today.summary.xp).toBe(10 + 11);
  });

  it("gives no bonus for an empty run and 404 for an unknown run", async () => {
    await prepare();
    const { runId } = await start();
    expect(await api.json(finish(runId))).toMatchObject({ rated: 0, xpAwarded: 0 });
    expect((await finish("01JZZZZZZZZZZZZZZZZZZZZZZZ")).status).toBe(404);
  });
});
