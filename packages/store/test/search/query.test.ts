import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  ensureHome,
  openDatabase,
  refreshCatalog,
  searchIndex,
  toFtsQuery,
} from "../../src/index.js";

it.each([
  ['title:x - NEAR(aa*) "', '"title" "x" "NEAR" "aa"*'],
  ["???", undefined],
  ["", undefined],
  ["x", '"x"'],
  ["東京", '"東京"*'],
  [
    "１ ₂ three four five six seven eight nine",
    '"1" "2" "three" "four" "five" "six" "seven" "eight"*',
  ],
])("converts %s to data tokens", (input, expected) => {
  expect(toFtsQuery(input)).toBe(expected);
});

it("matches accents, prefixes, aliases and only the chosen bridge, with bounded highlights", async () => {
  const folder = await mkdtemp(join(tmpdir(), "learn-rig-search-"));
  const ctx = await ensureHome({ homedir: folder, env: {} });
  const db = openDatabase(ctx);
  try {
    await cp(
      new URL("../../../../fixtures/rigs/spanish-mini/", import.meta.url),
      join(ctx.library.path, "paper"),
      { recursive: true },
    );
    const result = await refreshCatalog({ db, ctx, clock: () => 1 });
    const rigUuid = result.rigs[0]?.uuid;
    if (!rigUuid) throw new Error("missing fixture");
    const nodeId = db.sqlite
      .prepare("SELECT node_id FROM idx_node WHERE rig_uuid = ? AND is_retired = 0 LIMIT 1")
      .pluck()
      .get(rigUuid) as string;
    db.sqlite
      .prepare("INSERT INTO idx_id_alias VALUES (?, 'node', 'old-node-id', ?)")
      .run(rigUuid, nodeId);
    db.sqlite
      .prepare(
        "INSERT INTO idx_search (rig_uuid, doc_type, node_id, title, body, bridge_id) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(rigUuid, "bridge_entry", nodeId, "Árbol", "Árboles crecen", "test-bridge");
    const search = (q: string, active: string | null = null, rig = rigUuid, limit = 20) =>
      searchIndex(db, { q, rigUuid: rig, activeBridges: new Map([[rigUuid, active]]), limit });
    expect(search("arbol").some(({ bridgeId }) => bridgeId === "test-bridge")).toBe(false);
    expect(search("ARBOL", "test-bridge")).toContainEqual(
      expect.objectContaining({
        rigId: "spanish-mini",
        docType: "bridge_entry",
        snippet: {
          text: "Árboles crecen",
          highlights: [[0, 7]],
        },
      }),
    );
    expect(search("old-node-id", null, rigUuid, 1)).toEqual([expect.objectContaining({ nodeId })]);
    expect(search("arbol", "test-bridge", "unrelated")).toEqual([]);
    db.sqlite.exec("UPDATE rig SET availability = 'missing'");
    expect(search("old-node-id")).toEqual([]);
    expect(search("arbol", "test-bridge")).toEqual([]);
  } finally {
    db.close();
    await rm(folder, { recursive: true, force: true });
  }
});
