import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import SQLite from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { HomeContext } from "../home/config.js";
import { HomeError } from "../home/paths.js";
import * as schema from "./schema.js";

const migrationConfig = {
  migrationsFolder: fileURLToPath(new URL("../../migrations/", import.meta.url)),
};
export const SCHEMA_VERSION = 5;

type Home = string | HomeContext;
export type Clock = () => number;

export interface LearnerDatabase {
  db: ReturnType<typeof connect>;
  sqlite: SQLite.Database;
  close(): void;
}

function homePath(home: Home): string {
  return typeof home === "string" ? home : home.layout.home;
}

function connect(sqlite: SQLite.Database) {
  return drizzle(sqlite, { schema, casing: "snake_case" });
}

function connection(sqlite: SQLite.Database): LearnerDatabase {
  return { db: connect(sqlite), sqlite, close: () => sqlite.close() };
}

function configure(sqlite: SQLite.Database): void {
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
}

function version(sqlite: SQLite.Database): number {
  return sqlite.pragma("user_version", { simple: true }) as number;
}

/** The server owns migrations and write connections. Migration defaults are deterministic. */
export function openDatabase(home: Home, _options?: { clock: Clock }): LearnerDatabase {
  const folder = homePath(home);
  mkdirSync(folder, { recursive: true });
  const sqlite = new SQLite(join(folder, "learn-rig.db"));
  try {
    configure(sqlite);
    const current = version(sqlite);
    if (current > SCHEMA_VERSION) {
      throw new HomeError("precondition", "learn-rig.db was written by a newer learn-rig");
    }
    if (!sqlite.prepare("SELECT 1 FROM pragma_module_list WHERE name = 'fts5'").get()) {
      throw new HomeError("precondition", "learn-rig requires SQLite with FTS5 enabled");
    }
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("synchronous = NORMAL");
    const result = connection(sqlite);
    if (current < SCHEMA_VERSION) {
      migrate(result.db, migrationConfig);
      sqlite.pragma(`user_version = ${SCHEMA_VERSION}`);
    }
    return result;
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

export type ReadOnlyDatabase =
  | ({ ok: true } & LearnerDatabase)
  | { ok: false; reason: "missing" | "newer" | "unmigrated" };

/** Opens the existing database without creating the file or applying migrations. */
export function openDatabaseReadOnly(home: Home): ReadOnlyDatabase {
  const file = join(homePath(home), "learn-rig.db");
  let sqlite: SQLite.Database;
  try {
    sqlite = new SQLite(file, { readonly: true, fileMustExist: true });
  } catch (error) {
    if (!existsSync(file)) return { ok: false, reason: "missing" };
    throw error;
  }
  try {
    configure(sqlite);
    sqlite.pragma("synchronous = NORMAL");
    const current = version(sqlite);
    if (current > SCHEMA_VERSION || current === 0) {
      sqlite.close();
      return { ok: false, reason: current === 0 ? "unmigrated" : "newer" };
    }
    return { ok: true, ...connection(sqlite) };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
