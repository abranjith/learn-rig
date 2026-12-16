import { cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { openDatabase, SCHEMA_VERSION } from "@learn-rig/store";
import { expect, it } from "vitest";
import { z } from "zod";
import { rig, tempDir } from "./helpers/io.js";

const fixture = fileURLToPath(new URL("../../../fixtures/rigs/aws-mini/", import.meta.url));

it("reads current open flags across node renames without writing the learner database", async () => {
  const home = tempDir();
  const model = (await loadRig(await createFsReader(fixture))).rig;
  const layer = model?.content.get("vpc-basics")?.layers.find(({ level }) => level === 0);
  const bridge = model?.content
    .get("vpc-basics")
    ?.overlays.find(({ bridge }) => bridge === "azure");
  if (!model || !layer || !bridge) throw new Error("missing fixture content");
  const uuid = model.manifest.uuid;
  const database = openDatabase(home);
  try {
    database.sqlite
      .prepare(
        "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, 'paper', 'Paper', ?, 'available', 0, 0)",
      )
      .run(uuid, fixture);
    const flag = database.sqlite.prepare(
      "INSERT INTO progress_event (type, occurred_at, local_day, rig_uuid, node_id, level, bridge_id, content_hash) VALUES ('content_flagged', 0, '2026-12-15', ?, ?, ?, ?, ?)",
    );
    flag.run(uuid, "vpc-intro", 0, null, layer.contentHash);
    flag.run(uuid, "vpc-basics", 0, null, layer.contentHash);
    flag.run(uuid, "vpc-basics", 0, null, "sha256:stale");
    flag.run(uuid, "vpc-basics", null, "azure", bridge.contentHash);
    const dismissed = flag.run(uuid, "vpc-basics", 0, null, layer.contentHash);
    database.sqlite
      .prepare(
        "INSERT INTO progress_event (type, occurred_at, local_day, rig_uuid, ref_event_id) VALUES ('flag_dismissed', 0, '2026-12-15', ?, ?)",
      )
      .run(uuid, dismissed.lastInsertRowid);
  } finally {
    database.close();
  }
  const file = join(home, "learn-rig.db");
  const before = (await stat(file)).mtimeMs;
  const result = await rig(["status", fixture, "--json"], { env: { LEARN_RIG_HOME: home } });
  expect(result.code).toBe(0);
  expect(JSON.parse(result.out).flags).toEqual({
    available: true,
    flags: [
      { node: "vpc-basics", level: "L0", count: 2, contentHash: layer.contentHash },
      { node: "vpc-basics", bridge: "azure", count: 1, contentHash: bridge.contentHash },
    ],
  });
  expect((await stat(file)).mtimeMs).toBe(before);
});

it("reports an unmigrated home or a database from a newer version", async () => {
  const homedir = tempDir();
  const home = join(homedir, "learn-rig");
  await mkdir(home);
  const database = openDatabase(home);
  for (const [version, reason] of [
    [0, "initializes the database"],
    [SCHEMA_VERSION + 1, "written by a newer learn-rig"],
  ] as const) {
    database.sqlite.pragma(`user_version = ${version}`);
    const result = await rig(["status", fixture], { homedir });
    expect(result).toMatchObject({ code: 0, out: expect.stringContaining(reason) });
  }
  database.close();
});

it("prints ASCII coverage, phase progress, totals and flag availability", async () => {
  const { code, out } = await rig(["status", fixture]);
  expect(code).toBe(0);
  expect(out).toContain("[~] l1-networking  Working knowledge of networking  1/2");
  expect(out).toContain("next: l1-networking");
  expect(out).toMatch(/networking-overview \[overview\]/);
  expect(out).toContain("L0  5/5 (1 reviewed)");
  expect(out).toContain("[~] networking-bosses  Networking reviews  0/1");
  expect(out).toContain("cards 1/2 (0 rows without id)");
  expect(out).toMatch(/networking-boss \[boss\]\s+1\/4/);
  expect(out).toContain("learner flags appear after you first run `rig serve`");
  expect(out).not.toMatch(/[✓◐◇♛]/);
});

it("filters coverage in JSON and refuses unknown tracks", async () => {
  const schema = z.object({
    rig: z.object({ id: z.literal("aws-mini") }),
    coverage: z.object({ tracks: z.array(z.object({ id: z.string() })) }),
    phases: z.array(z.object({ id: z.string(), state: z.string() })),
    next: z.string().nullable(),
    flags: z.object({ available: z.literal(false) }),
    diagnostics: z.object({ errors: z.literal(0), warnings: z.literal(0) }),
  });
  const result = await rig(["status", fixture, "--track", "compute", "--json"]);
  expect(result.code).toBe(0);
  expect(schema.parse(JSON.parse(result.out)).coverage.tracks).toEqual([{ id: "compute" }]);
  expect(await rig(["status", fixture, "--track", "wrong"])).toMatchObject({
    code: 2,
    err: expect.stringContaining("unknown track"),
  });
});

it("looks up a library id without initializing the home", async () => {
  const homedir = tempDir();
  const library = tempDir();
  await cp(fixture, join(library, "aws-mini"), { recursive: true });
  const result = await rig(["status", "aws-mini"], {
    homedir,
    env: { LEARN_RIG_LIBRARY: library },
  });
  expect(result).toMatchObject({ code: 0, out: expect.stringContaining("next: l1-networking") });
  expect(await readdir(homedir)).toEqual([]);
});

it("reports working-tree errors and proposed curricula without changing files", async () => {
  const folder = tempDir();
  await cp(fixture, folder, { recursive: true });
  const layer = join(folder, "nodes", "vpc-basics", "L0.md");
  const modified = (await readFile(layer, "utf8")).replace("status: draft", "status: broken");
  await writeFile(layer, modified);
  const homedir = tempDir();
  await rig(["config", "get", "library"], { homedir });
  const snapshot = () => readdir(homedir, { recursive: true });
  const before = await snapshot();
  const broken = await rig(["status", folder], { homedir });
  expect(broken).toMatchObject({
    code: 0,
    out: expect.stringContaining("1 error: run rig validate"),
  });
  expect(broken.out).toContain("Coverage");
  expect(await readFile(layer, "utf8")).toBe(modified);
  expect(await snapshot()).toEqual(before);
  const curriculum = join(folder, "curriculum.yaml");
  await writeFile(
    curriculum,
    (await readFile(curriculum, "utf8")).replace("status: approved", "status: proposed"),
  );
  const proposed = await rig(["status", folder]);
  expect(proposed).toMatchObject({
    code: 0,
    out: expect.stringContaining("approve the topic list first"),
  });
  expect(proposed.out).not.toContain("\nCoverage\n");
});
