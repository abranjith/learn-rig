import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { StagingResult } from "../ops/types.js";

/**
 * Reading back what the Designer wrote in its staging folder (`new`, `revise`). Files are read
 * through the staging reader, which refuses anything outside the folder.
 */

/** The proposals the agent wrote (`proposals/*.md` in staging), by rig-relative path. */
export async function stagedProposals(staging: StagingResult): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  let names: string[];
  try {
    names = await readdir(join(staging.dir, "proposals"));
  } catch {
    return out;
  }
  for (const name of names.sort()) {
    const path = `proposals/${name}`;
    const text = await staging.read(path);
    if (text !== undefined) {
      out[path] = text;
    }
  }
  return out;
}

/**
 * Every file in staging except the ones named in `skip` and those under `skipDirs` (top-level
 * folders), by staging-relative path. The Designer ops pass these on as writes, so
 * `validateWrites` reports anything the agent should not have written (a node layer, a note).
 */
export async function stagedFiles(
  staging: StagingResult,
  options: { readonly skip: readonly string[]; readonly skipDirs: readonly string[] },
): Promise<Record<string, string>> {
  const skip = new Set(options.skip);
  const skipDirs = new Set(options.skipDirs);
  const out: Record<string, string> = {};
  const walk = async (dir: string, prefix: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!(prefix === "" && skipDirs.has(entry.name))) {
          await walk(join(dir, entry.name), path);
        }
      } else if (entry.isFile() && !skip.has(path)) {
        const text = await staging.read(path);
        if (text !== undefined) {
          out[path] = text;
        }
      }
    }
  };
  await walk(staging.dir, "");
  return out;
}
