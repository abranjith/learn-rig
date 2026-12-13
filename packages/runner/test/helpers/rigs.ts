import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createMemoryReader, loadRig, type Rig } from "@learn-rig/contract";
import { FIXTURES, type PaperRig } from "./temp-repo.js";

/** Every file of a paper rig, by rig-relative path. */
export function fixtureFiles(rig: PaperRig): Record<string, string> {
  const root = join(FIXTURES, rig);
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else {
        out[relative(root, path).split(sep).join("/")] = readFileSync(path, "utf8");
      }
    }
  };
  walk(root);
  return out;
}

/** Loads a rig from files, with writes applied (null deletes). Throws when it cannot load. */
export async function rigFrom(
  files: Readonly<Record<string, string>>,
  writes: Readonly<Record<string, string | null>> = {},
): Promise<Rig> {
  const merged: Record<string, string> = { ...files };
  for (const [path, content] of Object.entries(writes)) {
    if (content === null) {
      delete merged[path];
    } else {
      merged[path] = content;
    }
  }
  const loaded = await loadRig(createMemoryReader(merged));
  if (loaded.rig === undefined) {
    throw new Error(`rig did not load: ${JSON.stringify(loaded.diagnostics)}`);
  }
  return loaded.rig;
}
