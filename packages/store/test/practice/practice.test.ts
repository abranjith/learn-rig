import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appendProgressEvent,
  flaggedItemIds,
  layerPracticeState,
  loadAliases,
  readProgressEvents,
  recordAnswer,
  recordFlag,
  recordLayerRead,
  resetLayerQuestions,
  reviewStates,
} from "../../src/index.js";
import { DAY, HASH_B, type PaperDatabase, paperDatabase } from "../support/paper.js";

let paper: PaperDatabase;
beforeEach(async () => {
  paper = await paperDatabase();
});
afterEach(() => paper.close());

const NODE = "vpc-basics";

function answer(
  itemId: string,
  correct: boolean,
  overrides: Partial<Parameters<typeof recordAnswer>[2]> = {},
) {
  return recordAnswer(
    paper.db,
    loadAliases(paper.db),
    {
      rigUuid: paper.rigUuid,
      nodeId: NODE,
      itemId,
      level: 0,
      bridgeId: null,
      contentHash: paper.layerHash(NODE, 0),
      kind: "choice",
      choice: ["a"],
      correct,
      ...overrides,
    },
    paper.clock,
  );
}
const reset = () =>
  resetLayerQuestions(
    paper.db,
    loadAliases(paper.db),
    { rigUuid: paper.rigUuid, nodeId: NODE, level: 0 },
    paper.clock,
  );

describe("recordLayerRead", () => {
  const read = (contentHash = paper.layerHash(NODE, 0), nodeId = NODE) =>
    recordLayerRead(
      paper.db,
      { rigUuid: paper.rigUuid, nodeId, level: 0, contentHash },
      paper.clock,
    );

  it("records once per layer version and learning day", () => {
    expect(read()).toEqual({ recorded: true });
    expect(read()).toEqual({ recorded: false });
    expect(read(HASH_B)).toEqual({ recorded: true });
    paper.time.now += DAY;
    expect(read()).toEqual({ recorded: true });
    const reads = readProgressEvents(paper.db).events.filter(({ type }) => type === "layer_read");
    expect(reads).toHaveLength(3);
    expect(reads[0]).toMatchObject({ nodeId: NODE, level: 0 });
  });

  it("rejects a read without a level or hash", () => {
    expect(() =>
      appendProgressEvent(
        paper.db,
        { type: "layer_read", rigUuid: paper.rigUuid, nodeId: NODE, contentHash: HASH_B },
        paper.clock,
      ),
    ).toThrow();
    expect(() =>
      appendProgressEvent(
        paper.db,
        { type: "layer_read", rigUuid: paper.rigUuid, nodeId: NODE, level: 0 },
        paper.clock,
      ),
    ).toThrow();
  });
});

describe("recordAnswer", () => {
  it("awards XP for a first correct answer and creates a new review card due now", () => {
    expect(answer("q-vpc-region", true)).toMatchObject({
      xpAwarded: 10,
      practice: false,
      reviewItem: "created",
    });
    expect(reviewStates(paper.db)).toEqual([
      expect.objectContaining({
        itemId: "q-vpc-region",
        nodeId: NODE,
        level: 0,
        itemKind: "choice",
        fsrsState: "new",
        dueAt: paper.time.now,
      }),
    ]);
  });

  it("makes a wrong first answer a review item too, with no XP", () => {
    expect(answer("q-vpc-region", false)).toMatchObject({
      xpAwarded: 0,
      practice: false,
      reviewItem: "created",
    });
    expect(reviewStates(paper.db)).toHaveLength(1);
  });

  it("refuses a second answer until the layer is reset", () => {
    answer("q-vpc-region", false);
    expect(answer("q-vpc-region", true)).toBe("already_answered");
    expect(reset()).toEqual({ reset: true });
    expect(answer("q-vpc-region", true)).toMatchObject({ xpAwarded: 10, reviewItem: "exists" });
  });

  it("treats a correct answer after an earlier correct one as practice", () => {
    answer("q-vpc-region", true);
    reset();
    expect(answer("q-vpc-region", true)).toMatchObject({ xpAwarded: 0, practice: true });
    reset();
    expect(answer("q-vpc-region", false)).toMatchObject({ xpAwarded: 0, practice: true });
  });

  it("never duplicates or resets an existing review row", () => {
    answer("q-vpc-region", true);
    const before = reviewStates(paper.db);
    paper.time.now += DAY;
    reset();
    answer("q-vpc-region", false);
    expect(reviewStates(paper.db)).toEqual(before);
  });

  it("follows a renamed question for XP and the review row", () => {
    paper.db.sqlite
      .prepare("INSERT INTO idx_id_alias VALUES (?, 'item', 'old-question', 'q-vpc-region')")
      .run(paper.rigUuid);
    answer("old-question", true, {});
    reset();
    const outcome = answer("q-vpc-region", true);
    expect(outcome).toMatchObject({ xpAwarded: 0, practice: true, reviewItem: "exists" });
  });

  it("rolls the event back when the review row cannot be written", () => {
    expect(() => answer("q-vpc-region", true, { kind: "" })).toThrow();
    expect(readProgressEvents(paper.db).events).toHaveLength(0);
    expect(reviewStates(paper.db)).toHaveLength(0);
  });

  it("rejects an answer with no choice", () => {
    expect(() => answer("q-vpc-region", true, { choice: [] })).toThrow();
  });
});

describe("resetLayerQuestions", () => {
  it("records nothing when no question was answered since the last reset", () => {
    expect(reset()).toEqual({ reset: false });
    answer("q-vpc-region", true);
    expect(reset()).toEqual({ reset: true });
    expect(reset()).toEqual({ reset: false });
  });

  it("clears only its own layer", () => {
    answer("q-vpc-region", true);
    answer("q-vpc-local-route", true, { level: 1 });
    reset();
    const aliases = loadAliases(paper.db);
    const state = (level: number) =>
      layerPracticeState(paper.db, aliases, { rigUuid: paper.rigUuid, nodeId: NODE, level });
    expect(state(0)).toMatchObject({ resetCount: 1 });
    expect(state(0).answers.size).toBe(0);
    expect([...state(1).answers.keys()]).toEqual(["q-vpc-local-route"]);
  });

  it("includes answers recorded under a node's former id", () => {
    answer("q-vpc-region", true, { nodeId: "vpc-intro" });
    const state = layerPracticeState(paper.db, loadAliases(paper.db), {
      rigUuid: paper.rigUuid,
      nodeId: NODE,
      level: 0,
    });
    expect(state.answers.get("q-vpc-region")).toMatchObject({ correct: true, choice: ["a"] });
  });
});

describe("flaggedItemIds", () => {
  const flag = (itemId: string, contentHash: string, bridgeId?: string) =>
    recordFlag(
      paper.db,
      {
        rigUuid: paper.rigUuid,
        nodeId: NODE,
        target: bridgeId
          ? { type: "bridge_question", bridgeId, itemId }
          : { type: "question", level: 0, itemId },
        contentHash,
        reason: "unclear",
      },
      paper.clock,
    ).flag.id;
  const flagged = () => flaggedItemIds(paper.db, loadAliases(paper.db), paper.rigUuid);

  it("lists a question while its report is open and the layer is unchanged", () => {
    const id = flag("q-vpc-region", paper.layerHash(NODE, 0));
    expect([...flagged()]).toEqual(["q-vpc-region"]);
    appendProgressEvent(
      paper.db,
      { type: "flag_dismissed", rigUuid: paper.rigUuid, refEventId: id },
      paper.clock,
    );
    expect(flagged().size).toBe(0);
  });

  it("drops a report made against another layer version", () => {
    flag("q-vpc-region", HASH_B);
    expect(flagged().size).toBe(0);
  });

  it("follows the overlay hash for bridge questions", () => {
    const overlay = paper.db.sqlite
      .prepare(
        "SELECT bridge_id, content_hash FROM idx_bridge_entry WHERE rig_uuid = ? AND node_id = ?",
      )
      .get(paper.rigUuid, NODE) as { bridge_id: string; content_hash: string };
    flag("q-vpc-azure-vnet", overlay.content_hash, overlay.bridge_id);
    expect([...flagged()]).toEqual(["q-vpc-azure-vnet"]);
    flag("q-vpc-region", overlay.content_hash, overlay.bridge_id);
    expect(flagged().has("q-vpc-region")).toBe(true);
  });

  it("ignores beat reports", () => {
    recordFlag(
      paper.db,
      {
        rigUuid: paper.rigUuid,
        nodeId: NODE,
        target: { type: "beat", level: 0, blockId: "b1" },
        contentHash: paper.layerHash(NODE, 0),
        reason: "unclear",
      },
      paper.clock,
    );
    expect(flagged().size).toBe(0);
  });
});
