import { cp, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadRig, rigCoverage } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  buildIndexRows,
  ensureHome,
  flattenAliases,
  openDatabase,
  refreshCatalog,
  updateConfig,
} from "../../src/index.js";

const fixtures = new URL("../../../../fixtures/rigs/", import.meta.url);
const names = ["aws-mini", "spanish-mini", "swimming-mini"];
let folder: string;
let ctx: Awaited<ReturnType<typeof ensureHome>>;
let db: ReturnType<typeof openDatabase>;
let now = 1000;
const clock = () => ++now;
const refresh = () => refreshCatalog({ db, ctx, clock });

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "learn-rig-catalog-"));
  ctx = await ensureHome({ env: {}, homedir: folder });
  db = openDatabase(ctx);
});
afterEach(async () => {
  db.close();
  await rm(folder, { recursive: true, force: true });
});

it("flattens alias chains and discards cycles, self aliases, and chains entering cycles", () => {
  const result = flattenAliases(
    new Map([
      ["a", "b"],
      ["b", "c"],
      ["x", "y"],
      ["y", "x"],
      ["z", "z"],
      ["q", "z"],
    ]),
  );
  expect([...result.aliases]).toEqual([
    ["a", "c"],
    ["b", "c"],
  ]);
  expect(result.cycles).toEqual(["x", "y", "z", "q"]);
});

it("indexes the paper rigs, agrees with file coverage, and reindexes a changed layer without touching history", async () => {
  for (const name of names)
    await cp(new URL(`${name}/`, fixtures), join(ctx.library.path, name), { recursive: true });
  const first = await refresh();
  expect(first.rigs.every(({ availability }) => availability === "available")).toBe(true);
  expect(first.rigs).toHaveLength(3);
  for (const row of first.rigs) {
    if (!row.path) throw new Error("missing fixture");
    const { rig } = await loadRig(await createFsReader(row.path));
    if (!rig) throw new Error("fixture did not load");
    const indexed = buildIndexRows(rig);
    const check = db.sqlite
      .prepare("SELECT COUNT(*) FROM idx_layer WHERE rig_uuid = ?")
      .pluck()
      .get(row.uuid);
    const coverage = rigCoverage(rig);
    expect(indexed.nodes.some(({ role }) => role === "overview")).toBe(true);
    expect(indexed.nodes.some(({ role }) => role === "boss")).toBe(true);
    expect(indexed.layers.some(({ uncitedBeatCount }) => (uncitedBeatCount ?? 0) > 0)).toBe(
      row.humanId === "swimming-mini",
    );
    const written = Object.values(coverage.totals.levels).reduce(
      (sum, level) => sum + level.written,
      0,
    );
    expect(check).toBe(written);
    console.log(`${row.humanId}: ${check} indexed layers`);
  }
  const target = first.rigs.find(({ humanId }) => humanId === "aws-mini");
  if (!target?.path) throw new Error("missing fixture");
  const layer = db.sqlite
    .prepare(
      "SELECT file_path, content_hash FROM idx_layer WHERE rig_uuid = ? ORDER BY file_path LIMIT 1",
    )
    .get(target.uuid) as { file_path: string; content_hash: string };
  const file = join(target.path, layer.file_path);
  await writeFile(
    file,
    (await readFile(file, "utf8")).replace(
      /(:::beat[^\r\n]*\r?\n)/,
      "$1\nA changed explanation.\n",
    ),
  );
  db.sqlite
    .prepare(
      "INSERT INTO job (id, origin, op, rig_uuid, args, created_at, updated_at) VALUES ('01234567890123456789012345', 'cli', 'author', ?, '{}', 1, 1)",
    )
    .run(target.uuid);
  await refresh();
  expect(
    db.sqlite
      .prepare("SELECT content_hash FROM idx_layer WHERE rig_uuid = ? AND file_path = ?")
      .pluck()
      .get(target.uuid, layer.file_path),
  ).not.toBe(layer.content_hash);
  expect(db.sqlite.prepare("SELECT COUNT(*) FROM job").pluck().get()).toBe(1);
});

it("preserves history through moves, invalid content, a replaced uuid and removal", async () => {
  const original = join(folder, "external");
  const moved = join(folder, "moved");
  await cp(new URL("spanish-mini/", fixtures), original, { recursive: true });
  await updateConfig(ctx.home.path, (config) => ({ ...config, rigs: [original] }));
  const first = (await refresh()).rigs[0];
  expect(first).toMatchObject({ availability: "available" });
  if (!first) throw new Error("missing rig");
  await rename(original, moved);
  expect((await refresh()).rigs[0]).toMatchObject({ path: null, availability: "missing" });
  await updateConfig(ctx.home.path, (config) => ({ ...config, rigs: [moved] }));
  expect((await refresh()).rigs[0]).toMatchObject({
    availability: "available",
    firstSeenAt: first.firstSeenAt,
  });
  await writeFile(join(moved, "curriculum.yaml"), "not: [");
  await cp(new URL("swimming-mini/", fixtures), join(ctx.library.path, "good"), {
    recursive: true,
  });
  let result = await refresh();
  expect(result.rigs.find(({ uuid }) => uuid === first.uuid)?.availability).toBe("invalid");
  expect(result.loaded.size).toBe(1);
  const manifest = join(moved, "rig.yaml");
  await writeFile(
    manifest,
    (await readFile(manifest, "utf8")).replace(first.uuid, "b8e33079-e42e-42d1-85df-b8d52c437f8e"),
  );
  result = await refresh();
  expect(result.rigs.find(({ uuid }) => uuid === first.uuid)?.path).toBeNull();
  expect(result.rigs).toHaveLength(3);
  await updateConfig(ctx.home.path, (config) => ({ ...config, rigs: [] }));
  expect((await refresh()).rigs.find(({ uuid }) => uuid === first.uuid)?.availability).toBe(
    "unregistered",
  );
});

it.each([
  ["a broken outline", "curriculum.yaml", "status: approved\ntracks:\n  - id: netw"],
  ["a half-written outline", "curriculum.yaml", "not: ["],
  ["an empty outline", "curriculum.yaml", ""],
  ["a half-written manifest", "rig.yaml", "contract: ^1.0.0\nuuid: 961bdf"],
  ["a missing manifest", "rig.yaml", undefined],
])("keepLoaded keeps the last good course with %s", async (_name, name, text) => {
  const path = join(ctx.library.path, "swimming-mini");
  await cp(new URL("swimming-mini/", fixtures), path, { recursive: true });
  const first = await refresh();
  const uuid = first.rigs[0]?.uuid ?? "";
  const layers = () =>
    db.sqlite.prepare("SELECT COUNT(*) FROM idx_layer WHERE rig_uuid = ?").pluck().get(uuid);
  const count = layers();
  expect(count).toBeGreaterThan(0);
  const file = join(path, name);
  const good = await readFile(file, "utf8");
  if (text === undefined) await rm(file);
  else await writeFile(file, text);
  const live = await refreshCatalog({
    db,
    ctx,
    clock,
    only: uuid,
    previousLoaded: first.loaded,
    keepLoaded: true,
  });
  if (text === undefined) {
    // A folder without a manifest is no course, also while a job runs.
    expect(live.rigs[0]?.availability).not.toBe("available");
  } else {
    expect(live.rigs[0]).toMatchObject({ uuid, availability: "available" });
    expect(live.loaded.get(uuid)?.rig.curriculum).toBeDefined();
    expect(layers()).toBe(count);
    const plain = await refreshCatalog({ db, ctx, clock });
    expect(plain.rigs.find((row) => row.uuid === uuid)?.availability).not.toBe("available");
  }
  await writeFile(file, good);
  expect((await refresh()).rigs.find((row) => row.uuid === uuid)?.availability).toBe("available");
});

it("keeps a course available when only its waiting changes no longer apply", async () => {
  const path = join(ctx.library.path, "aws");
  await cp(new URL("aws-mini/", fixtures), path, { recursive: true });
  const file = join(path, "curriculum.yaml");
  const text = await readFile(file, "utf8");
  await writeFile(
    file,
    `${text.trimEnd()}\npendingChangeSet:\n  note: x\n  changes:\n    - { type: retire, id: gone }\n`,
  );
  const [row] = (await refresh()).rigs;
  expect(row).toMatchObject({ availability: "available", hasPendingChangeSet: true });
  expect(row?.diagnostics).toContainEqual(
    expect.objectContaining({
      severity: "error",
      field: expect.stringContaining("pendingChangeSet"),
    }),
  );
});
