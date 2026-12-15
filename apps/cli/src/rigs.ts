import type { Dirent } from "node:fs";
import { readdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { type Manifest, parseManifest, RIG_MANIFEST_FILE } from "@learn-rig/contract";
import type { Config, HomeContext } from "@learn-rig/store";

/** Where a rig was found. */
export type RigOrigin = "library" | "root" | "registered";

/** A folder holding a `rig.yaml`, with its manifest when it parses. */
export interface RigCandidate {
  readonly path: string;
  readonly origin: RigOrigin;
  readonly manifest: Manifest | undefined;
}

export interface DiscoveryResult {
  readonly rigs: readonly RigCandidate[];
  /** Places that were searched, for "not found" messages. */
  readonly searched: readonly string[];
  readonly warnings: readonly string[];
}

async function readManifestAt(dir: string): Promise<Manifest | undefined | null> {
  let text: string;
  try {
    text = await readFile(join(dir, RIG_MANIFEST_FILE), "utf8");
  } catch {
    return null;
  }
  return parseManifest(text).manifest;
}

async function childFolders(dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => join(dir, entry.name))
    .sort();
}

/**
 * Lists the rigs learn-rig knows about: the immediate child folders of the library and of every
 * extra root that hold a `rig.yaml`, plus the registered rig paths (plan §4). Reads manifests
 * only. A registered path that no longer exists is a warning, never an error.
 */
export async function discoverRigs(
  home: Pick<HomeContext, "library" | "platform">,
  config: Config,
): Promise<DiscoveryResult> {
  const rigs: RigCandidate[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  const searched = [home.library.path, ...config.roots];

  const add = async (path: string, origin: RigOrigin, manifest: Manifest | undefined) => {
    let key = path;
    try {
      key = await realpath(path);
    } catch {
      // Keep the path as given.
    }
    const folded = home.platform === "win32" ? key.toLowerCase() : key;
    if (seen.has(folded)) {
      return;
    }
    seen.add(folded);
    rigs.push({ path, origin, manifest });
  };

  for (const [index, base] of searched.entries()) {
    for (const child of await childFolders(base)) {
      const manifest = await readManifestAt(child);
      if (manifest !== null) {
        await add(child, index === 0 ? "library" : "root", manifest);
      }
    }
  }
  for (const path of config.rigs) {
    const manifest = await readManifestAt(path);
    if (manifest === null) {
      warnings.push(`registered rig ${path} no longer exists or has no ${RIG_MANIFEST_FILE}`);
      continue;
    }
    await add(path, "registered", manifest);
  }

  const byUuid = new Map<string, string>();
  for (const rig of rigs) {
    const uuid = rig.manifest?.uuid;
    if (uuid === undefined) {
      continue;
    }
    const other = byUuid.get(uuid);
    if (other === undefined) {
      byUuid.set(uuid, rig.path);
    } else {
      warnings.push(`the rig uuid ${uuid} is used by two folders: ${other} and ${rig.path}`);
    }
  }
  return {
    rigs,
    searched: [...searched, ...(config.rigs.length > 0 ? ["registered rigs"] : [])],
    warnings,
  };
}
