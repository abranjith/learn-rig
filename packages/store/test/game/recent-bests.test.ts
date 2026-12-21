import { expect, it } from "vitest";
import { appendProgressEvent, recentReplayBests } from "../../src/index.js";
import { paperDatabase } from "../support/paper.js";

it("groups complete rounds after aliases and limits by latest finish", async () => {
  const paper = await paperDatabase();
  const { db, rigUuid } = paper;
  try {
    expect(recentReplayBests(db)).toEqual([]);
    db.sqlite
      .prepare("INSERT INTO idx_id_alias VALUES (?, 'node', 'past', 'vpc-basics')")
      .run(rigUuid);
    function play(n: number, nodeId: string, level: number, correct = true, items = 2) {
      for (let position = 1; position <= items; position++) {
        paper.time.now++;
        appendProgressEvent(
          db,
          {
            type: "question_answered",
            rigUuid,
            nodeId,
            level,
            itemId: "q-" + position,
            runId: "01JZ000000000000000000000" + n,
            contentHash: "sha256:" + "a".repeat(64),
            data: { context: "replay", correct, choice: ["a"], position, of: 2 },
          },
          paper.clock,
        );
      }
    }
    play(1, "past", 0);
    play(2, "vpc-basics", 1);
    play(3, "vpc-basics", 0, false);
    play(4, "vpc-basics", 1, true, 1);
    expect(recentReplayBests(db)).toMatchObject([
      { nodeId: "vpc-basics", level: 0, best: { correct: 2 }, last: { correct: 0 } },
      { level: 1 },
    ]);
    expect(recentReplayBests(db, 1)).toHaveLength(1);
    expect(recentReplayBests(db, 0)).toEqual([]);
    // keep drops records before the limit, so an older kept record still fills it.
    const older = recentReplayBests(db, 1, undefined, undefined, ({ level }) => level === 1);
    expect(older).toMatchObject([{ nodeId: "vpc-basics", level: 1 }]);
    expect(recentReplayBests(db, 3, undefined, undefined, () => false)).toEqual([]);
  } finally {
    await paper.close();
  }
});
