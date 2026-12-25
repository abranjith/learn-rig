import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureHome, openDatabase } from "@learn-rig/store";
import { createApp } from "../../src/app.js";
import type { JobRunner } from "../../src/jobs/runner.js";
import type { ServerLogger } from "../../src/logger.js";
import { RigCache } from "../../src/rig-cache.js";

export const token = "test-session-token";
export const host = "127.0.0.1:7317";
export const origin = `http://${host}`;
export const headers = {
  host,
  origin,
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
};
const fixtures = new URL("../../../../fixtures/rigs/", import.meta.url);

export function copyRig(name: string, destination: string) {
  return cp(new URL(`${name}/`, fixtures), destination, { recursive: true });
}

export interface FixtureOptions {
  /** First clock value; each read adds 1 ms. Defaults to 1. */
  start?: number;
  jobs?: JobRunner;
}

export async function fixture(logger?: ServerLogger, { start = 1, jobs }: FixtureOptions = {}) {
  const folder = await mkdtemp(join(tmpdir(), "learn-rig-server-"));
  const home = await ensureHome({ homedir: folder, env: {} });
  const db = openDatabase(home);
  let time = start;
  const clock = () => ++time;
  const cache = new RigCache(db, home, clock);
  await copyRig("aws-mini", join(home.library.path, "paper"));
  await cache.refresh();
  const app = createApp({
    token,
    port: 7317,
    ...(logger ? { logger } : {}),
    services: { db, home, cache, clock, reconcile: async () => ({ imported: 0 }) },
    ...(jobs ? { jobs } : {}),
  });
  return {
    app,
    db,
    home,
    cache,
    folder,
    clock,
    /** Moves the clock forward by `ms`. */
    advance(ms: number) {
      time += ms;
    },
    async close() {
      db.close();
      await rm(folder, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}
