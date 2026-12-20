import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import SQLite from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openDatabase, SCHEMA_VERSION } from "../../src/db/open.js";

const MIGRATIONS = fileURLToPath(new URL("../../migrations/", import.meta.url));
const uuid = "6a1c5601-2a1d-4ae8-b461-18b502ac55e0";
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "learn-rig-migrate-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

/** A database at schema version 2 (migrations 0000 and 0001), as an older learn-rig wrote it. */
function versionTwoDatabase(): void {
  const old = join(home, "old-migrations");
  mkdirSync(join(old, "meta"), { recursive: true });
  for (const file of ["0000_learner_database.sql", "0001_search_and_triggers.sql"]) {
    cpSync(join(MIGRATIONS, file), join(old, file));
  }
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, "meta/_journal.json"), "utf8"));
  journal.entries = journal.entries.slice(0, 2);
  writeFileSync(join(old, "meta/_journal.json"), JSON.stringify(journal));
  const sqlite = new SQLite(join(home, "learn-rig.db"));
  sqlite.pragma("foreign_keys = ON");
  migrate(drizzle(sqlite), { migrationsFolder: old });
  sqlite.pragma("user_version = 2");
  sqlite
    .prepare(
      "INSERT INTO rig (uuid, human_id, title, last_known_path, availability, first_seen_at, updated_at) VALUES (?, 'paper', 'Paper', '/paper', 'available', 0, 0)",
    )
    .run(uuid);
  sqlite
    .prepare(
      `INSERT INTO scenario_submission (id, rig_uuid, scenario_item_id, node_id, scenario_content_hash, created_at, updated_at)
       VALUES (1, ?, 'sc-a', 'boss', 'sha256:${"a".repeat(64)}', 100, 100)`,
    )
    .run(uuid);
  sqlite
    .prepare(
      `INSERT INTO scenario_round (submission_id, round_no, answer, status, submitted_at, updated_at)
       VALUES (1, 1, '{"sections":{"a":"x"}}', 'failed', 100, 100)`,
    )
    .run();
  sqlite.close();
}

it("adds finished_at and failure to a version-2 database without losing rows", () => {
  versionTwoDatabase();
  const db = openDatabase(home);
  try {
    expect(db.sqlite.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect(db.sqlite.prepare("SELECT id, finished_at FROM scenario_submission").all()).toEqual([
      { id: 1, finished_at: null },
    ]);
    expect(db.sqlite.prepare("SELECT round_no, status, failure FROM scenario_round").all()).toEqual(
      [{ round_no: 1, status: "failed", failure: null }],
    );
    db.sqlite
      .prepare(`UPDATE scenario_round SET failure = '{"code":"interrupted","message":"x"}'`)
      .run();
    expect(() => db.sqlite.prepare("UPDATE scenario_round SET status = 'pending'").run()).toThrow(
      /CHECK/,
    );
    expect(() => db.sqlite.prepare("UPDATE scenario_round SET failure = 'not json'").run()).toThrow(
      /CHECK/,
    );
    expect(() =>
      db.sqlite.prepare("UPDATE scenario_submission SET finished_at = 99").run(),
    ).toThrow(/CHECK/);
    db.sqlite.prepare("UPDATE scenario_submission SET finished_at = 100").run();
  } finally {
    db.close();
  }
});
