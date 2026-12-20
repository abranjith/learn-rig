import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import SQLite from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openDatabase, SCHEMA_VERSION } from "../../src/db/open.js";
import { patchSettings, readSettings } from "../../src/settings/repo.js";

const MIGRATIONS = fileURLToPath(new URL("../../migrations/", import.meta.url));
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "learn-rig-migrate-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

/** A database at schema version 3 (migrations 0000–0002) with changed settings. */
function versionThreeDatabase(): void {
  const old = join(home, "old-migrations");
  mkdirSync(join(old, "meta"), { recursive: true });
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, "meta/_journal.json"), "utf8"));
  journal.entries = journal.entries.slice(0, 3);
  for (const { tag } of journal.entries)
    cpSync(join(MIGRATIONS, `${tag}.sql`), join(old, `${tag}.sql`));
  writeFileSync(join(old, "meta/_journal.json"), JSON.stringify(journal));
  const sqlite = new SQLite(join(home, "learn-rig.db"));
  sqlite.pragma("foreign_keys = ON");
  migrate(drizzle(sqlite), { migrationsFolder: old });
  sqlite.pragma("user_version = 3");
  sqlite
    .prepare(
      "UPDATE learner_setting SET theme = 'dark', is_calm_mode = 1, day_starts_at_hour = 6 WHERE id = 1",
    )
    .run();
  sqlite.close();
}

it("adds lesson_mode to a version-3 database and keeps the other settings", () => {
  versionThreeDatabase();
  const db = openDatabase(home);
  try {
    expect(SCHEMA_VERSION).toBe(4);
    expect(db.sqlite.pragma("user_version", { simple: true })).toBe(4);
    expect(
      db.sqlite
        .prepare("SELECT theme, is_calm_mode, day_starts_at_hour, lesson_mode FROM learner_setting")
        .all(),
    ).toEqual([{ theme: "dark", is_calm_mode: 1, day_starts_at_hour: 6, lesson_mode: "scroll" }]);
    expect(() =>
      db.sqlite.prepare("UPDATE learner_setting SET lesson_mode = 'other'").run(),
    ).toThrow(/CHECK/);
  } finally {
    db.close();
  }
});

it("reads and patches the lesson mode", () => {
  const db = openDatabase(home);
  try {
    expect(readSettings(db).lessonMode).toBe("scroll");
    const result = patchSettings(db, { lessonMode: "step" }, () => 1000);
    expect(result).toMatchObject({ ok: true, settings: { lessonMode: "step", theme: "system" } });
    expect(readSettings(db).lessonMode).toBe("step");
    patchSettings(db, { theme: "light" }, () => 2000);
    expect(readSettings(db)).toMatchObject({ lessonMode: "step", theme: "light" });
    patchSettings(db, { lessonMode: "scroll" }, () => 3000);
    expect(readSettings(db).lessonMode).toBe("scroll");
  } finally {
    db.close();
  }
});
