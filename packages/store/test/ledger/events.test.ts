import { afterEach, beforeEach, expect, it } from "vitest";
import { appendProgressEvent, readProgressEvents, suggestNextNodes } from "../../src/index.js";
import { type PaperDatabase, paperDatabase } from "../support/paper.js";

let paper: PaperDatabase;
beforeEach(async () => {
  paper = await paperDatabase();
});
afterEach(() => paper.close());

const RUN = "01JZ0000000000000000000001";

it("reads typed events in order, per rig or across rigs", () => {
  appendProgressEvent(
    paper.db,
    { type: "review_run_started", runId: RUN, data: { item_count: 2 } },
    paper.clock,
  );
  appendProgressEvent(
    paper.db,
    {
      type: "review_rated",
      rigUuid: paper.rigUuid,
      nodeId: "vpc-basics",
      itemId: "fc-vpc",
      runId: RUN,
      data: { rating: 3, combo: 1 },
    },
    paper.clock,
  );
  const all = readProgressEvents(paper.db);
  expect(all.skipped).toBe(0);
  expect(all.events.map(({ type }) => type)).toEqual(["review_run_started", "review_rated"]);
  expect(all.events[1]).toMatchObject({ level: null, runId: RUN, data: { rating: 3, combo: 1 } });
  expect(readProgressEvents(paper.db, { rigUuid: paper.rigUuid }).events).toHaveLength(1);
});

it("skips rows whose data does not fit their type or version", () => {
  const insert = paper.db.sqlite.prepare(
    "INSERT INTO progress_event (type, occurred_at, local_day, rig_uuid, node_id, level, item_id, content_hash, data_version, data) VALUES ('question_answered', 1, '2026-12-16', ?, 'n', 0, 'i', ?, ?, ?)",
  );
  const hash = `sha256:${"c".repeat(64)}`;
  insert.run(paper.rigUuid, hash, 1, JSON.stringify({ correct: "yes" }));
  insert.run(
    paper.rigUuid,
    hash,
    2,
    JSON.stringify({ correct: true, choice: ["a"], context: "follow_up" }),
  );
  insert.run(
    paper.rigUuid,
    hash,
    1,
    JSON.stringify({ correct: true, choice: ["a"], context: "follow_up" }),
  );
  const { events, skipped } = readProgressEvents(paper.db);
  expect(skipped).toBe(2);
  expect(events).toHaveLength(1);
});

it("rejects cross-rig events with a rig and rig events without one", () => {
  expect(() =>
    appendProgressEvent(
      paper.db,
      { type: "review_run_finished", runId: RUN, rigUuid: paper.rigUuid },
      paper.clock,
    ),
  ).toThrow();
  expect(() =>
    appendProgressEvent(
      paper.db,
      { type: "review_rated", nodeId: "n", itemId: "i", runId: RUN, data: { rating: 5, combo: 1 } },
      paper.clock,
    ),
  ).toThrow();
});

// Mirror these cases in apps/web/test/features/course/layout.test.ts.
it("suggests the next unseen topic whose prerequisites were studied, recent rigs first", () => {
  const nodes = [
    { id: "intro", title: "Intro", role: "overview" as const, requires: [], firstLevel: "L0" },
    { id: "one", title: "One", role: "concept" as const, requires: ["intro"], firstLevel: "L0" },
    { id: "empty", title: "Empty", role: "concept" as const, requires: [], firstLevel: undefined },
    { id: "boss", title: "Boss", role: "boss" as const, requires: [], firstLevel: "L0" },
  ];
  const rig = (uuid: string, lastReadEventId: number, mastery: [string, "studied"][]) => ({
    uuid,
    title: uuid,
    lastReadEventId,
    nodes,
    mastery: new Map(mastery),
  });
  expect(
    suggestNextNodes([rig("a", 1, []), rig("b", 9, [["intro", "studied"]])]).map(
      ({ rigUuid, nodeId }) => [rigUuid, nodeId],
    ),
  ).toEqual([
    ["b", "one"],
    ["a", "intro"],
  ]);
  expect(suggestNextNodes([rig("a", 1, []), rig("b", 2, []), rig("c", 3, [])], 2)).toHaveLength(2);
  expect(
    suggestNextNodes([
      rig("a", 1, [
        ["intro", "studied"],
        ["one", "studied"],
      ]),
    ]),
  ).toEqual([]);
});
