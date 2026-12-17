import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  finishRun,
  loadAliases,
  profileRigs,
  progressSummary,
  rateItem,
  rebuildReviewItemStates,
  recordAnswer,
  recordFlag,
  recordLayerRead,
  resetLayerQuestions,
  reviewStates,
  rigMastery,
  runStatus,
  startRun,
  todayQueue,
} from "../../src/index.js";
import { DAY, type PaperDatabase, paperDatabase } from "../support/paper.js";

const RUN = "01JZ0000000000000000000001";
const RUN_2 = "01JZ0000000000000000000002";
let paper: PaperDatabase;
beforeEach(async () => {
  paper = await paperDatabase();
});
afterEach(() => paper.close());

const NODE = "vpc-basics";
const answer = (itemId: string, correct: boolean, nodeId = NODE) =>
  recordAnswer(
    paper.db,
    loadAliases(paper.db),
    {
      rigUuid: paper.rigUuid,
      nodeId,
      itemId,
      level: 0,
      bridgeId: null,
      contentHash: paper.layerHash(nodeId, 0),
      kind: "choice",
      choice: ["a"],
      correct,
    },
    paper.clock,
  );
const read = (nodeId = NODE) =>
  recordLayerRead(
    paper.db,
    { rigUuid: paper.rigUuid, nodeId, level: 0, contentHash: paper.layerHash(nodeId, 0) },
    paper.clock,
  );
const queue = (options: { available?: Set<string>; newPerDay?: number } = {}) =>
  todayQueue(paper.db, paper.time.now, {
    available: options.available ?? new Set([paper.rigUuid]),
    ...(options.newPerDay === undefined ? {} : { newPerDay: options.newPerDay }),
  });
const rate = (itemId: string, rating: 1 | 2 | 3 | 4, kind = "choice", runId = RUN) =>
  rateItem(
    paper.db,
    loadAliases(paper.db),
    { runId, rigUuid: paper.rigUuid, nodeId: NODE, itemId, level: 0, kind, rating },
    paper.clock,
  );

describe("todayQueue", () => {
  it("serves answered questions (right or wrong) at once, and nothing due later", () => {
    answer("q-vpc-region", true);
    answer("q-vpc-range", false);
    expect(
      queue()
        .due.map(({ itemId }) => itemId)
        .sort(),
    ).toEqual(["q-vpc-range", "q-vpc-region"]);
    startRun(paper.db, { runId: RUN, itemCount: 2 }, paper.clock);
    expect(rate("q-vpc-region", 3)).toMatchObject({ xpAwarded: 1 });
    expect(queue().due.map(({ itemId }) => itemId)).toEqual(["q-vpc-range"]);
  });

  it("leaves out retired and reported items and keeps their rows", () => {
    answer("q-vpc-region", true);
    answer("q-vpc-default-old", true);
    recordFlag(
      paper.db,
      {
        rigUuid: paper.rigUuid,
        nodeId: NODE,
        target: { type: "question", level: 0, itemId: "q-vpc-region" },
        contentHash: paper.layerHash(NODE, 0),
        reason: "incorrect",
      },
      paper.clock,
    );
    const retired = paper.db.sqlite
      .prepare("SELECT is_retired FROM idx_practice_item WHERE rig_uuid = ? AND item_id = ?")
      .pluck()
      .get(paper.rigUuid, "q-vpc-default-old");
    expect(retired).toBe(1);
    expect(queue().due).toEqual([]);
    expect(reviewStates(paper.db)).toHaveLength(2);
  });

  it("counts items of unavailable rigs or missing items instead of serving them", () => {
    answer("q-vpc-region", true);
    expect(queue({ available: new Set() })).toMatchObject({ due: [], unavailable: 1 });
    paper.db.sqlite
      .prepare("DELETE FROM idx_practice_item WHERE rig_uuid = ? AND item_id = ?")
      .run(paper.rigUuid, "q-vpc-region");
    expect(queue()).toMatchObject({ due: [], unavailable: 1 });
  });

  it("resolves a review row stored under a question's former id", () => {
    answer("q-vpc-region", true);
    paper.db.sqlite.prepare("UPDATE review_item_state SET item_id = 'old-question'").run();
    paper.db.sqlite
      .prepare("INSERT INTO idx_id_alias VALUES (?, 'item', 'old-question', 'q-vpc-region')")
      .run(paper.rigUuid);
    expect(queue().due.map(({ itemId }) => itemId)).toEqual(["q-vpc-region"]);
  });

  it("adds new flashcards only for read nodes, within the daily limit", () => {
    expect(queue().newFlashcards).toEqual([]);
    read();
    expect(queue().newFlashcards.map(({ itemId }) => itemId)).toEqual(["fc-vpc"]);
    expect(queue({ newPerDay: 0 }).newFlashcards).toEqual([]);
    startRun(paper.db, { runId: RUN, itemCount: 1 }, paper.clock);
    expect(rate("fc-vpc", 3, "flashcard")).toMatchObject({ xpAwarded: 1 });
    expect(queue().newFlashcards).toEqual([]);
    expect(queue({ newPerDay: 1 }).newFlashcards).toEqual([]);
  });
});

describe("review runs", () => {
  it("rates cards, refuses repeats and late ratings, and sums the run", () => {
    answer("q-vpc-region", true);
    startRun(paper.db, { runId: RUN, itemCount: 2 }, paper.clock);
    expect(rate("q-vpc-region", 3)).toMatchObject({ xpAwarded: 1 });
    expect(rate("q-vpc-region", 4)).toBe("already_rated");
    expect(rate("fc-vpc", 1, "flashcard")).toMatchObject({ xpAwarded: 0 });
    expect(rate("fc-vpc", 1, "flashcard", RUN_2)).toBe("not_found");
    const aliases = loadAliases(paper.db);
    expect(finishRun(paper.db, aliases, RUN, paper.clock)).toEqual({
      rated: 2,
      recalled: 1,
      xpAwarded: 11,
    });
    expect(finishRun(paper.db, aliases, RUN, paper.clock)).toBe("run_finished");
    expect(rate("q-vpc-local-route", 3)).toBe("run_finished");
    expect(finishRun(paper.db, aliases, RUN_2, paper.clock)).toBe("not_found");
    expect(progressSummary(paper.db, paper.time.now).xp).toBe(10 + 11);
  });

  it("updates the FSRS state and points it at the rating event", () => {
    answer("q-vpc-region", true);
    startRun(paper.db, { runId: RUN, itemCount: 1 }, paper.clock);
    paper.time.now += 1000;
    rate("q-vpc-region", 3);
    const [row] = reviewStates(paper.db);
    expect(row).toMatchObject({ reps: 1, lastReviewAt: paper.time.now, updatedAt: paper.time.now });
    expect(row?.dueAt).toBeGreaterThan(paper.time.now);
    const status = runStatus(paper.db, loadAliases(paper.db), RUN);
    expect(status).not.toBe("not_found");
    const last = paper.db.sqlite.prepare("SELECT max(id) FROM progress_event").pluck().get();
    expect(row?.sourceEventId).toBe(last);
  });

  it("finishes an empty run without run XP", () => {
    startRun(paper.db, { runId: RUN, itemCount: 1 }, paper.clock);
    expect(finishRun(paper.db, loadAliases(paper.db), RUN, paper.clock)).toEqual({
      rated: 0,
      recalled: 0,
      xpAwarded: 0,
    });
  });
});

describe("rebuildReviewItemStates", () => {
  it("replays the ledger into the same rows the incremental writes produced", () => {
    read();
    answer("q-vpc-region", true);
    answer("q-vpc-range", false);
    resetLayerQuestions(
      paper.db,
      loadAliases(paper.db),
      { rigUuid: paper.rigUuid, nodeId: NODE, level: 0 },
      paper.clock,
    );
    paper.time.now += DAY;
    answer("q-vpc-range", true);
    startRun(paper.db, { runId: RUN, itemCount: 3 }, paper.clock);
    rate("q-vpc-region", 3);
    rate("q-vpc-range", 1);
    rate("fc-vpc", 4, "flashcard");
    finishRun(paper.db, loadAliases(paper.db), RUN, paper.clock);
    paper.time.now += 3 * DAY;
    startRun(paper.db, { runId: RUN_2, itemCount: 2 }, paper.clock);
    rate("q-vpc-region", 2, "choice", RUN_2);
    rate("fc-vpc", 3, "flashcard", RUN_2);
    const incremental = reviewStates(paper.db);
    expect(rebuildReviewItemStates(paper.db)).toBe(3);
    expect(reviewStates(paper.db)).toEqual(incremental);
  });

  it("empties the projection when the ledger has no answers", () => {
    expect(rebuildReviewItemStates(paper.db)).toBe(0);
  });
});

describe("summaries", () => {
  it("derives mastery for active nodes and profile rows", () => {
    read();
    answer("q-vpc-region", true);
    answer("q-vpc-range", true);
    const mastery = rigMastery(paper.db, paper.rigUuid, [NODE, "subnets-and-routing"]);
    expect(mastery.nodes).toEqual({ [NODE]: "checked", "subnets-and-routing": "unseen" });
    expect(mastery.counts).toMatchObject({ checked: 1, unseen: 1 });
    expect(rigMastery(paper.db, paper.rigUuid).nodes).toEqual({ [NODE]: "checked" });
    const rigs = profileRigs(paper.db, [
      { uuid: paper.rigUuid, humanId: "paper", title: "Paper", availability: "missing" },
      {
        uuid: "00000000-0000-4000-8000-00000000000f",
        humanId: "x",
        title: "Unused",
        availability: "missing",
      },
    ]);
    expect(rigs).toEqual([
      expect.objectContaining({ uuid: paper.rigUuid, reviewItems: 2, nodes: 1 }),
    ]);
  });

  it("summarises XP, level and a one-day streak", () => {
    read();
    answer("q-vpc-region", true);
    expect(progressSummary(paper.db, paper.time.now)).toEqual({
      xp: 10,
      level: 1,
      levelStartXp: 0,
      nextLevelXp: 100,
      streak: { days: 1, best: 1, todayDone: true, atRisk: false },
    });
    paper.time.now += DAY;
    expect(progressSummary(paper.db, paper.time.now).streak).toMatchObject({
      days: 1,
      atRisk: true,
    });
  });
});
