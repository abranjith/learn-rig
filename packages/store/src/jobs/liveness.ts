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

export async function jobLiveness({
  locksDir,
  hostname,
  isAlive,
}: {
  locksDir: string;
  hostname: string;
  isAlive: (pid: number) => boolean;
}): Promise<Set<string>> {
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
      const parsed = lockInfoSchema.parse(
        JSON.parse(await readFile(join(locksDir, entry.name), "utf8")),
      );
      if (
        (parsed.hostname !== hostname || isAlive(parsed.pid)) &&
        ulidSchema.safeParse(parsed.jobId).success
      ) {
        live.add(parsed.jobId);
      }
    } catch {
      // An invalid or concurrently removed lock has no usable process identity.
    }
  }
  return live;
}
