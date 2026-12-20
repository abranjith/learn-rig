import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import SQLite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, openDatabaseReadOnly, SCHEMA_VERSION } from "../../src/db/open.js";

const uuid = "6a1c5601-2a1d-4ae8-b461-18b502ac55e0";
const seedRig =
  "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, 'paper', 'Paper', '/paper', 'available', 0, 0)";

describe("learner database", () => {
  let home: string;
  let handles: Array<{ close(): void }>;
  function open() {
    const handle = openDatabase(home);
    handles.push(handle);
    return handle.sqlite;
  }

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "learn-rig-db-"));
    handles = [];
  });

  afterEach(() => {
    for (const handle of handles.reverse()) handle.close();
    rmSync(home, { force: true, recursive: true });
  });

  it("creates every table and planned index and applies the connection settings", () => {
    const sqlite = open();
    const names = sqlite.prepare("SELECT name FROM sqlite_schema").pluck().all();
    expect(names).toEqual(
      expect.arrayContaining([
        "learner_setting",
        "rig",
        "rig_preference",
        "progress_event",
        "review_item_state",
        "scenario_submission",
        "scenario_round",
        "job",
        "job_commit",
        "idx_track",
        "idx_node",
        "idx_id_alias",
        "idx_prerequisite",
        "idx_layer",
        "idx_bridge",
        "idx_bridge_entry",
        "idx_practice_item",
        "idx_search",
        "idx_rig_human_id",
        "idx_progress_event_rig_node_level",
        "idx_progress_event_rig_item",
        "idx_progress_event_local_day",
        "idx_progress_event_run",
        "idx_progress_event_flags",
        "idx_progress_event_ref",
        "idx_review_item_state_due",
        "idx_scenario_submission_rig_item",
        "idx_scenario_round_job",
        "idx_job_created",
        "idx_job_rig_created",
        "idx_idx_node_track",
        "idx_idx_prerequisite_requires",
        "idx_idx_practice_item_draw",
      ]),
    );
    expect(sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
    expect(sqlite.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(sqlite.pragma("busy_timeout", { simple: true })).toBe(5000);
    expect(sqlite.pragma("synchronous", { simple: true })).toBe(1);
    expect(sqlite.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect(
      readMigrationFiles({ migrationsFolder: join(import.meta.dirname, "../../migrations") }),
    ).toHaveLength(SCHEMA_VERSION);
    expect(sqlite.prepare("SELECT * FROM learner_setting").all()).toEqual([
      {
        id: 1,
        theme: "system",
        is_calm_mode: 0,
        day_starts_at_hour: 4,
        updated_at: 0,
        lesson_mode: "scroll",
      },
    ]);
  });

  it("preserves settings when the database is reopened", () => {
    open().exec("UPDATE learner_setting SET theme = 'light'");
    expect(open().prepare("SELECT theme FROM learner_setting").pluck().all()).toEqual(["light"]);
  });

  it("rejects invalid identifiers, days, levels, scope and incomplete grades", () => {
    const sqlite = open();
    expect(() => sqlite.prepare(seedRig).run("invalid")).toThrow(/CHECK/);
    sqlite.prepare(seedRig).run(uuid);
    const event = sqlite.prepare(
      "INSERT INTO progress_event (type, occurred_at, local_day, rig_uuid, level) VALUES (?, 1, ?, ?, ?)",
    );
    for (const [type, day, rig, level] of [
      ["layer_read", "yesterday", uuid, 0],
      ["layer_read", "2026-12-15", uuid, 5],
      ["layer_read", "2026-12-15", null, 0],
      ["quest_completed", "2026-12-15", uuid, null],
    ] as const) {
      expect(() => event.run(type, day, rig, level)).toThrow(/CHECK/);
    }
    sqlite
      .prepare(
        "INSERT INTO scenario_submission (rig_uuid, scenario_item_id, node_id, scenario_content_hash, created_at, updated_at) VALUES (?, 'item', 'node', 'sha256:123', 1, 1)",
      )
      .run(uuid);
    expect(() =>
      sqlite.exec(
        "INSERT INTO scenario_round (submission_id, round_no, answer, status, submitted_at, updated_at) VALUES (1, 1, '{}', 'graded', 1, 1)",
      ),
    ).toThrow(/CHECK/);
  });

  it("protects the ledger from updates and searches accents by prefix", () => {
    const sqlite = open();
    sqlite.exec(
      "INSERT INTO progress_event (type, occurred_at, local_day) VALUES ('quest_completed', 1, '2026-12-15')",
    );
    expect(() => sqlite.exec("UPDATE progress_event SET occurred_at = 2")).toThrow(
      "progress_event is append-only",
    );
    sqlite.prepare("INSERT INTO idx_search (title) VALUES (?)").run("árboles");
    expect(
      sqlite.prepare("SELECT title FROM idx_search WHERE idx_search MATCH ?").pluck().all("arbol*"),
    ).toEqual(["árboles"]);
  });

  it("restricts deletion of durable parents and cascades through the derived index", () => {
    const sqlite = open();
    sqlite.prepare(seedRig).run(uuid);
    sqlite
      .prepare(
        "INSERT INTO job (id, origin, op, rig_uuid, args, created_at, updated_at) VALUES ('01234567890123456789012345', 'cli', 'author', ?, '{}', 1, 1)",
      )
      .run(uuid);
    sqlite
      .prepare(
        "INSERT INTO idx_track (rig_uuid, track_id, title, position) VALUES (?, 'track', 'Track', 0)",
      )
      .run(uuid);
    sqlite
      .prepare(
        "INSERT INTO idx_node (rig_uuid, node_id, track_id, title, position) VALUES (?, 'node', 'track', 'Node', 0)",
      )
      .run(uuid);
    sqlite
      .prepare(
        "INSERT INTO idx_layer (rig_uuid, node_id, level, content_hash, word_count, beat_count, generated_at, file_path) VALUES (?, 'node', 0, 'sha256:123', 0, 0, 0, 'node.md')",
      )
      .run(uuid);
    expect(() => sqlite.exec("DELETE FROM rig")).toThrow(/FOREIGN KEY/);
    sqlite.exec("DELETE FROM idx_track");
    expect(sqlite.prepare("SELECT * FROM idx_node").all()).toEqual([]);
    expect(sqlite.prepare("SELECT * FROM idx_layer").all()).toEqual([]);
  });

  it("distinguishes a missing or unmigrated file and refuses future schemas", () => {
    expect(openDatabaseReadOnly(home)).toEqual({ ok: false, reason: "missing" });
    const sqlite = new SQLite(join(home, "learn-rig.db"));
    handles.push(sqlite);
    expect(openDatabaseReadOnly(home)).toEqual({ ok: false, reason: "unmigrated" });
    sqlite.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    expect(openDatabaseReadOnly(home)).toEqual({ ok: false, reason: "newer" });
    expect(() => openDatabase(home)).toThrow("written by a newer learn-rig");
  });

  it("rejects writes with a read-only connection", () => {
    open();
    const result = openDatabaseReadOnly(home);
    if (!result.ok) throw new Error(result.reason);
    handles.push(result);
    expect(() => result.sqlite.exec("DELETE FROM learner_setting")).toThrow(/readonly/);
  });
});
