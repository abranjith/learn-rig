import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { profileSchema, rigMasterySchema, todaySchema } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixture } from "./helpers/fixture.js";
import { DAY, NOON, practiceClient, rigPath } from "./helpers/practice.js";

let context: Awaited<ReturnType<typeof fixture>>;
const api = practiceClient(() => context);
beforeEach(async () => {
  context = await fixture(undefined, { start: NOON });
});
afterEach(async () => {
  await context.close();
});

const today = async () => todaySchema.parse(await api.json(api.get("/api/today")));
const mastery = async () => rigMasterySchema.parse(await api.json(api.get(`${rigPath}/mastery`)));
const profile = async () => profileSchema.parse(await api.json(api.get("/api/profile")));

describe("mastery", () => {
  it("counts every active node as unseen before any reading", async () => {
    const result = await mastery();
    expect(Object.keys(result.nodes)).toHaveLength(7);
    expect(new Set(Object.values(result.nodes))).toEqual(new Set(["unseen"]));
    expect(result.counts).toEqual({ unseen: 7, studied: 0, checked: 0, retained: 0, applied: 0 });
  });

  it("moves a node to studied when read and checked after two correct answers", async () => {
    await api.read("vpc-intro");
    const studied = await mastery();
    expect(studied.nodes).toMatchObject({
      "vpc-basics": "studied",
      "networking-overview": "unseen",
    });
    expect(studied.nodes).not.toHaveProperty("vpc-intro");
    await api.answer("q-vpc-region", ["a"]);
    expect((await mastery()).nodes["vpc-basics"]).toBe("studied");
    await api.answer("q-vpc-range", ["a"]);
    const result = await mastery();
    expect(result.nodes["vpc-basics"]).toBe("checked");
    expect(result.counts).toMatchObject({ unseen: 6, checked: 1 });
  });

  it("does not check a node from answers at a level never read", async () => {
    await api.read("vpc-basics", "L1");
    await api.answer("q-vpc-region", ["a"]);
    await api.answer("q-vpc-range", ["a"]);
    expect((await mastery()).nodes["vpc-basics"]).toBe("studied");
  });

  it("answers 404 for an unknown rig", async () => {
    expect((await api.get("/api/rigs/absent/mastery")).status).toBe(404);
  });
});

describe("today", () => {
  it("starts empty and suggests the first concept to read", async () => {
    const result = await today();
    expect(result.localDay).toBe("2026-12-16");
    expect(result.due).toEqual({ total: 0, newFlashcards: 0, byRig: [] });
    expect(result.summary).toMatchObject({
      xp: 0,
      level: 1,
      streak: { days: 0, todayDone: false },
    });
    expect(result.suggestions).toEqual([
      expect.objectContaining({ nodeId: "networking-overview", level: "L0" }),
    ]);
  });

  it("treats a removed prerequisite as met, as the course map does", async () => {
    const file = join(context.cache.resolve("aws-mini").path ?? "", "curriculum.yaml");
    const text = await readFile(file, "utf8");
    await writeFile(
      file,
      text.replace(
        "        role: overview\n        summary: The pieces of an AWS network",
        "        role: overview\n        requires: [nat-gateways]\n        summary: The pieces of an AWS network",
      ),
    );
    await context.cache.refresh();
    expect((await today()).suggestions).toEqual([
      expect.objectContaining({ nodeId: "networking-overview", level: "L0" }),
    ]);
  });

  it("counts answered questions as due and read nodes' flashcards as new", async () => {
    await api.read();
    await api.answer("q-vpc-region", ["a"]);
    const result = await today();
    expect(result.quests).toHaveLength(3);
    expect(result.quests[0]).toMatchObject({ kind: "read", done: true, xp: 15 });
    expect(result.due.total).toBe(2);
    expect(result.due.newFlashcards).toBe(1);
    expect(result.due.byRig).toEqual([
      expect.objectContaining({ rigId: "aws-mini", due: 1, newFlashcards: 1 }),
    ]);
    expect(result.summary).toMatchObject({ xp: 25, streak: { days: 1, todayDone: true } });
    expect(result.suggestions.map(({ nodeId }) => nodeId)).not.toContain("vpc-basics");
  });

  it("keeps the streak at risk on the next day and counts unavailable rigs", async () => {
    await api.read();
    await api.answer("q-vpc-region", ["a"]);
    context.advance(DAY);
    expect((await today()).summary.streak).toMatchObject({
      days: 1,
      todayDone: false,
      atRisk: true,
    });
    const row = context.cache.resolve("aws-mini");
    await writeFile(join(row.path ?? "", "rig.yaml"), "not: [valid");
    await context.cache.refresh();
    const result = await today();
    expect(result.due.total).toBe(0);
    expect(result.unavailable).toBe(1);
    expect(result.quests).toEqual([]);
  });
});

describe("profile", () => {
  it("lists rigs with mastery and review counts", async () => {
    await api.read();
    await api.answer("q-vpc-region", ["b"]);
    const result = await profile();
    expect(result.summary.xp).toBe(15);
    expect(result.rigs).toEqual([
      expect.objectContaining({
        humanId: "aws-mini",
        availability: "available",
        mastery: expect.objectContaining({ studied: 1, unseen: 6 }),
        reviewItems: 1,
      }),
    ]);
  });
});
it("previews coverage on GET and records it once on the next write", async () => {
  for (let i = 0; i < 7; i++) {
    await api.read();
    await api.post(`${rigPath}/nodes/vpc-basics/layers/L0/questions/reset`);
    expect((await api.answer("q-vpc-region", ["a"])).status).toBe(200);
    context.advance(DAY);
  }
  context.advance(DAY);
  const count = () =>
    context.db.sqlite
      .prepare("SELECT count(*) FROM progress_event WHERE type='streak_freeze_used'")
      .pluck()
      .get();
  expect((await today()).summary.streak).toMatchObject({
    days: 7,
    covered: ["2026-12-23"],
    freezes: { held: 0 },
  });
  expect(count()).toBe(0);
  await api.read();
  await api.read();
  expect(count()).toBe(1);
});
it("reveals a track and awards bronze for its overview", async () => {
  expect((await mastery()).revealed["vpc-basics"]).toBe(false);
  await api.read("networking-overview");
  const result = await mastery();
  expect(result.revealed["vpc-basics"]).toBe(true);
  expect((await profile()).rigs.find((r) => r.humanId === "aws-mini")?.collection).toEqual(
    result.tierCounts,
  );
  expect(result.tierCounts).toMatchObject({ none: 6, bronze: 1 });
});
