import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appendProgressEvent,
  dismissFlag,
  openDatabase,
  openFlags,
  recordFlag,
} from "@learn-rig/store";
import { expect, it } from "vitest";

it("validates event input before writing and allocates increasing ids", async () => {
  const home = await mkdtemp(join(tmpdir(), "learn-rig-ledger-"));
  const database = openDatabase(home);
  try {
    const rigUuid = "00000000-0000-4000-8000-000000000001";
    database.sqlite
      .prepare(
        "INSERT INTO rig(uuid, human_id, title, availability, last_known_path, first_seen_at, updated_at) VALUES (?, 'test', 'A topic', 'available', 'sample', 1, 1)",
      )
      .run(rigUuid);
    const target = { type: "beat", level: 0, blockId: "first" } as const;
    const base = {
      type: "content_flagged",
      rigUuid,
      nodeId: "test",
      target,
      data: { reason: "unclear" },
    };
    const hash = `sha256:${"a".repeat(64)}`;
    const clock = () => 1;
    expect(() => appendProgressEvent(database, base, clock)).toThrow();
    const first = appendProgressEvent(database, { ...base, contentHash: hash }, clock);
    expect(
      recordFlag(
        database,
        { rigUuid, nodeId: "test", target, contentHash: hash, reason: "unclear" },
        clock,
      ),
    ).toMatchObject({ created: false, flag: { id: first } });
    const second = recordFlag(
      database,
      {
        rigUuid,
        nodeId: "test",
        target,
        contentHash: `sha256:${"b".repeat(64)}`,
        reason: "unclear",
      },
      clock,
    );
    expect(second.created).toBe(true);
    expect(second.flag.id).toBeGreaterThan(first);
    expect(openFlags(database, rigUuid)).toMatchObject([
      { id: first, reason: "unclear", note: null, occurredAt: 1 },
      { id: second.flag.id, reason: "unclear", note: null, occurredAt: 1 },
    ]);
    expect(dismissFlag(database, `${rigUuid.slice(0, -1)}2`, first, clock)).toBe("not_found");
    expect(dismissFlag(database, rigUuid, first, clock)).toEqual({ dismissed: true });
    expect(dismissFlag(database, rigUuid, first, clock)).toBe("already_dismissed");
    expect(
      recordFlag(
        database,
        { rigUuid, nodeId: "test", target, contentHash: hash, reason: "unclear" },
        clock,
      ).created,
    ).toBe(true);
  } finally {
    database.close();
    await rm(home, { recursive: true, force: true });
  }
});
