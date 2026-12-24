import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { lockInfoSchema, ulidSchema } from "@learn-rig/contract";

export function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export interface LivenessCheck {
  readonly hostname: string;
  readonly isAlive: (pid: number) => boolean;
}

/** The job a lock file names, while its process may still run. Throws for an invalid file. */
function liveHolder(text: string, { hostname, isAlive }: LivenessCheck): string | undefined {
  const { jobId, pid, hostname: host } = lockInfoSchema.parse(JSON.parse(text));
  return (host !== hostname || isAlive(pid)) && ulidSchema.safeParse(jobId).success
    ? jobId
    : undefined;
}

/**
 * Whether a job holds the lock of this course right now. `build` asks for the lock a build holds
 * from start to end instead of the one held only while a part runs.
 */
export function rigLockHeld(
  locksDir: string,
  uuid: string,
  { build = false, ...check }: LivenessCheck & { readonly build?: boolean },
): boolean {
  try {
    const file = join(locksDir, `${build ? "build-" : ""}${uuid}.lock`);
    return liveHolder(readFileSync(file, "utf8"), check) !== undefined;
  } catch {
    // No lock, or one that says nothing usable.
    return false;
  }
}

export async function jobLiveness({
  locksDir,
  ...check
}: LivenessCheck & { readonly locksDir: string }): Promise<Set<string>> {
  const live = new Set<string>();
  const entries = await readdir(locksDir, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".lock")) continue;
    try {
      const jobId = liveHolder(await readFile(join(locksDir, entry.name), "utf8"), check);
      if (jobId !== undefined) live.add(jobId);
    } catch {
      // An invalid or concurrently removed lock has no usable process identity.
    }
  }
  return live;
}
