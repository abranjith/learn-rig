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
const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "learn-rig-migrate-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

/** A database at schema version 5 (migrations 0000 to 0004) with one job. */
function versionFiveDatabase(): unknown[] {
  const old = join(home, "old-migrations");
  mkdirSync(join(old, "meta"), { recursive: true });
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, "meta/_journal.json"), "utf8"));
  journal.entries = journal.entries.slice(0, 5);
  for (const { tag } of journal.entries)
    cpSync(join(MIGRATIONS, `${tag}.sql`), join(old, `${tag}.sql`));
  writeFileSync(join(old, "meta/_journal.json"), JSON.stringify(journal));
  const sqlite = new SQLite(join(home, "learn-rig.db"));
  sqlite.pragma("foreign_keys = ON");
  migrate(drizzle(sqlite), { migrationsFolder: old });
  sqlite.pragma("user_version = 5");
  sqlite
    .prepare(
      "INSERT INTO job (id, origin, op, args, status, created_at, updated_at) VALUES (?, 'cli', 'build', '{}', 'running', 1, 1)",
    )
    .run(id);
  const rows = sqlite.prepare("SELECT * FROM job").all();
  sqlite.close();
  return rows;
}

it("adds the build table to a version-5 database, with its checks and its cascade", () => {
  const before = versionFiveDatabase();
  const { sqlite, close } = openDatabase(home);
  try {
    expect(sqlite.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect(sqlite.prepare("SELECT * FROM job").all()).toEqual(before);
    const insert = sqlite.prepare(
      "INSERT INTO build (job_id, state, reason, continues_at, dismissed_at, updated_at) VALUES (?, ?, ?, ?, ?, 1)",
    );
    for (const bad of [
      ["unknown", null, null, null],
      ["paused", "", null, null],
      ["paused", "x".repeat(65), null, null],
      ["running", null, 5, null],
      ["waiting", null, null, 5],
    ]) {
      expect(() => insert.run(id, ...bad)).toThrow(/CHECK/);
    }
    expect(() => insert.run("01ARZ3NDEKTSV4RRFFQ69G5FAZ", "running", null, null, null)).toThrow(
      /FOREIGN KEY/,
    );
    insert.run(id, "waiting", "usage_limit", 5, null);
    sqlite.prepare("DELETE FROM job WHERE id = ?").run(id);
    expect(sqlite.prepare("SELECT count(*) FROM build").pluck().get()).toBe(0);
  } finally {
    close();
  }
});
