import { join } from "node:path";
import lockfile from "proper-lockfile";
import type { HomeContext } from "../home/config.js";
import { HomeError } from "../home/paths.js";

/** Allows one serving process per home while its read-only CLI clients remain independent. */
export async function acquireDatabaseWriter(home: HomeContext): Promise<() => Promise<void>> {
  const path = join(home.home.path, "learn-rig.db");
  try {
    return await lockfile.lock(path, { realpath: false, stale: 10_000, retries: 0 });
  } catch (cause) {
    throw new HomeError("precondition", "Another rig serve is using this learn-rig home", {
      cause,
    });
  }
}
