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
const first = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
const undo = "01ARZ3NDEKTSV4RRFFQ69G5FAW";
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "learn-rig-migrate-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

/** A database at schema version 4 (migrations 0000 to 0003) with a job and its revert. */
function versionFourDatabase(): unknown[] {
  const old = join(home, "old-migrations");
  mkdirSync(join(old, "meta"), { recursive: true });
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, "meta/_journal.json"), "utf8"));
  journal.entries = journal.entries.slice(0, 4);
  for (const { tag } of journal.entries)
    cpSync(join(MIGRATIONS, `${tag}.sql`), join(old, `${tag}.sql`));
  writeFileSync(join(old, "meta/_journal.json"), JSON.stringify(journal));
  const sqlite = new SQLite(join(home, "learn-rig.db"));
  sqlite.pragma("foreign_keys = ON");
  migrate(drizzle(sqlite), { migrationsFolder: old });
  sqlite.pragma("user_version = 4");
  const insert = sqlite.prepare(
    "INSERT INTO job (id, origin, op, args, status, decision, revert_job_id, created_at, updated_at) VALUES (?, 'cli', ?, '{}', 'succeeded', ?, ?, 1, 1)",
  );
  insert.run(undo, "revert", null, null);
  insert.run(first, "author", "reverted", undo);
  sqlite
    .prepare("INSERT INTO job_commit (job_id, seq, sha, committed_at) VALUES (?, 1, ?, 1)")
    .run(first, "a".repeat(40));
  const rows = sqlite.prepare("SELECT * FROM job ORDER BY id").all();
  sqlite.close();
  return rows;
}

it("adds parent_job_id to a version-4 database and keeps every row", () => {
  const before = versionFourDatabase();
  const { sqlite, close } = openDatabase(home);
  try {
    expect(sqlite.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect(sqlite.pragma("foreign_key_check")).toEqual([]);
    expect(sqlite.prepare("SELECT * FROM job ORDER BY id").all()).toEqual(
      before.map((row) => ({ ...(row as object), parent_job_id: null })),
    );
    expect(sqlite.prepare("SELECT count(*) FROM job_commit").pluck().get()).toBe(1);

    const setParent = sqlite.prepare("UPDATE job SET parent_job_id = ? WHERE id = ?");
    expect(() => setParent.run("01ARZ3NDEKTSV4RRFFQ69G5FAZ", undo)).toThrow(/FOREIGN KEY/);
    setParent.run(first, undo);
    sqlite.prepare("UPDATE job SET revert_job_id = NULL").run();
    expect(() => sqlite.prepare("DELETE FROM job WHERE id = ?").run(first)).toThrow(/FOREIGN KEY/);
    expect(
      sqlite.prepare("SELECT name FROM sqlite_master WHERE name = 'job_parent_job_id_idx'").all(),
    ).toHaveLength(1);
  } finally {
    close();
  }
});
