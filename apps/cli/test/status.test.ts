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

it("shows waiting and answered lesson requests", async () => {
  const path = join(tempDir(), "copy");
  await cp(fixture, path, { recursive: true });
  const text = await rig(["status", path]);
  expect(text.out).toContain(
    [
      "Sites lessons asked for",
      "  aws.amazon.com",
      "    Subnets and route tables (subnets-and-routing) L1, not written: The price",
    ].join("\n"),
  );
  expect(text.out.trimEnd().split("\n").at(-1)).toBe(
    `Answer them with \`rig plan edit ${path} --allow-request <site>\` or \`--refuse-request <site>\`.`,
  );
  // Two lessons that ask for one site are one group.
  const sources = join(path, "nodes/vpc-basics/sources.yaml");
  const before = await readFile(sources, "utf8");
  await writeFile(
    sources,
    `${before.trimEnd()}\nrequests:\n  - { site: aws.amazon.com, reason: Limits., depth: L1 }\n`,
  );
  const both = (await rig(["status", path])).out;
  expect(both.split("  aws.amazon.com\n")).toHaveLength(2);
  expect(both).toContain("(vpc-basics) L1: Limits.");
  expect((await rig(["status", path, "--track", "compute"])).out).not.toContain("asked for");
  const file = join(path, "rig.yaml");
  await writeFile(
    file,
    (await readFile(file, "utf8")).replace("docs.aws.amazon.com", "aws.amazon.com"),
  );
  const ready = (await rig(["status", path])).out;
  expect(ready).toContain("  aws.amazon.com (allowed now)\n");
  // The other lesson isn't written, so the next build writes it with the site.
  expect(ready).toContain("--level L1 --node vpc-basics --regenerate");
  expect(ready).not.toContain("not written");
  expect(ready).not.toContain("--allow-request");
  expect(JSON.parse((await rig(["status", path, "--json"])).out).siteRequests).toMatchObject([
    { state: "ready", target: { type: "site", host: "aws.amazon.com" } },
  ]);
});

it("lists what the latest build couldn't write, without what was written since", async () => {
  const homedir = tempDir();
  const jobs = join(homedir, "learn-rig", "jobs");
  await mkdir(jobs, { recursive: true });
  const uuid = "72b1b4b8-a232-4270-87ad-a64eb202e625";
  const jobId = "01JFABCDEFGHJKMNPQRSTVWXYZ";
  const part = { part: "l1-networking", index: 2, of: 3, jobs: [], done: 1, total: 2, costUsd: 0 };
  const problem = (node: string, level: string) => ({
    scope: `node:${node}/${level}`,
    node,
    level,
    code: "max_turns",
    message: "The turn limit was reached.",
  });
  const siteRequests = [
    { page: "https://docs.example.org/routes", reason: "It lists the limits." },
  ];
  const events = [
    {
      type: "job_start",
      op: "build",
      opVersion: "1.0.0",
      origin: "cli",
      rig: { uuid, id: "aws-mini", path: fixture },
      args: {},
      concurrency: 1,
    },
    {
      ...part,
      type: "part_end",
      status: "incomplete",
      failed: [
        { ...problem("subnets-and-routing", "L1"), siteRequests },
        problem("vpc-basics", "L1"),
        problem("removed-topic", "L0"),
      ],
      skipped: [{ ...problem("networking-boss", "scenarios"), level: undefined }],
    },
    { type: "build_state", state: "finished", reason: "incomplete", message: "Not done." },
  ];
  await writeFile(
    join(jobs, `${jobId}.jsonl`),
    events
      .map((data, seq) =>
        JSON.stringify({ v: 1, jobId, seq, at: "2026-12-24T00:00:00.000Z", ...data }),
      )
      .join("\n"),
  );
  const { out } = await rig(["status", fixture], { homedir });
  expect(out).toContain("subnets-and-routing/L1 (failed): The turn limit was reached.");
  expect(out).toContain("asked for https://docs.example.org/routes: It lists the limits.");
  expect(out).toContain("networking-boss/scenarios (skipped)");
  expect(out).not.toMatch(/vpc-basics\/L1|removed-topic/);
  const json = JSON.parse((await rig(["status", fixture, "--json"], { homedir })).out);
  expect(json.unwritten).toMatchObject([
    { node: "subnets-and-routing", outcome: "failed", siteRequests },
    { node: "networking-boss", outcome: "skipped" },
  ]);
  // The request in the course, and the one only the build's log has.
  expect(json.siteRequests).toMatchObject([
    { target: { type: "site", host: "aws.amazon.com" } },
    { target: { type: "page", url: "https://docs.example.org/routes" }, state: "open" },
  ]);
  const other = await rig(["status", fixture, "--track", "compute", "--json"], { homedir });
  expect(JSON.parse(other.out).unwritten).toEqual([]);
});
