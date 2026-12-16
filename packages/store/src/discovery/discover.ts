import { lstat, readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  type Diagnostic,
  humanIdSchema,
  MAX_FILE_BYTES,
  type Manifest,
  parseManifest,
  parseYaml,
  RIG_MANIFEST_FILE,
  rigUuidSchema,
} from "@learn-rig/contract";
import { createFsReader, type PathPlatform } from "@learn-rig/contract/node";
import { z } from "zod";
import type { Config, HomeContext } from "../home/config.js";

export type RigOrigin = "library" | "root" | "registered";
const identitySchema = z.object({
  uuid: rigUuidSchema,
  id: humanIdSchema.optional().catch(undefined),
  title: z.string().min(1).max(200).optional().catch(undefined),
  contract: z.string().min(1).max(32).optional().catch(undefined),
});

export interface RigCandidate {
  readonly path: string;
  readonly origin: RigOrigin;
  readonly root?: string;
  readonly manifest: Manifest | undefined;
  readonly identity: z.infer<typeof identitySchema> | undefined;
  readonly compatibility: ReturnType<typeof parseManifest>["compatibility"];
  readonly problem?: string;
  readonly diagnostics: readonly Diagnostic[];
}

export interface DuplicateRig {
  uuid: string;
  kept: string;
  others: string[];
}

export interface DiscoveryResult {
  readonly rigs: readonly RigCandidate[];
  readonly duplicates: readonly DuplicateRig[];
  readonly missingRegistered: readonly string[];
  readonly searched: readonly string[];
  readonly warnings: readonly string[];
}

export function pathKey(platform: PathPlatform, path: string): string {
  return platform === "win32" ? path.toLowerCase() : path;
}

export async function realPathOrOriginal(path: string): Promise<string> {
  return realpath(path).catch(() => path);
}

export async function readCandidate(
  path: string,
  origin: RigOrigin,
  root?: string,
): Promise<RigCandidate | undefined> {
  let directory: string;
  try {
    directory = await realpath(path);
    if (!(await stat(directory)).isDirectory()) return undefined;
    await lstat(join(directory, RIG_MANIFEST_FILE));
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? ""))
      return undefined;
    return {
      path,
      origin,
      ...(root ? { root } : {}),
      manifest: undefined,
      identity: undefined,
      compatibility: "unknown",
      diagnostics: [],
      problem: "cannot access rig.yaml",
    };
  }

  const location = { path: directory, origin, ...(root ? { root } : {}) };
  try {
    const metadata = await stat(join(directory, RIG_MANIFEST_FILE));
    if (!metadata.isFile() || metadata.size > MAX_FILE_BYTES)
      throw new Error("invalid manifest file");
    const reader = await createFsReader(directory);
    const text = await reader.read(RIG_MANIFEST_FILE);
    const { manifest, compatibility, diagnostics } = parseManifest(text);
    const identity =
      manifest ?? identitySchema.safeParse(parseYaml(RIG_MANIFEST_FILE, text).parsed?.value).data;
    return {
      ...location,
      manifest,
      identity,
      compatibility,
      diagnostics,
      ...(manifest
        ? {}
        : {
            problem:
              diagnostics.find((problem) => problem.severity === "error")?.message ??
              "invalid rig.yaml",
          }),
    };
  } catch {
    return {
      ...location,
      manifest: undefined,
      identity: undefined,
      compatibility: "unknown",
      diagnostics: [],
      problem: "cannot read rig.yaml",
    };
  }
}

async function childFolders(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => join(dir, entry.name))
      .sort();
  } catch {
    return [];
  }
}

/** Scans configured folders and selects one real path per uuid in discovery order. */
export async function discoverRigs(
  home: Pick<HomeContext, "library" | "platform">,
  config: Config,
): Promise<DiscoveryResult> {
  const rigs: RigCandidate[] = [];
  const warnings: string[] = [];
  const missingRegistered: string[] = [];
  const seen = new Set<string>();
  const byUuid = new Map<string, DuplicateRig>();
  const add = (candidate: RigCandidate) => {
    const key = pathKey(home.platform, candidate.path);
    if (seen.has(key)) return;
    seen.add(key);
    const uuid = candidate.identity?.uuid;
    const other = uuid === undefined ? undefined : byUuid.get(uuid);
    if (other) {
      other.others.push(candidate.path);
      warnings.push(
        `the rig uuid ${other.uuid} is used by two folders: ${other.kept} and ${candidate.path}`,
      );
      return;
    }
    if (uuid !== undefined) byUuid.set(uuid, { uuid, kept: candidate.path, others: [] });
    rigs.push(candidate);
  };
  for (const path of config.rigs) {
    const candidate = await readCandidate(path, "registered");
    if (candidate) add(candidate);
    else {
      missingRegistered.push(path);
      warnings.push(`registered rig ${path} no longer exists or has no ${RIG_MANIFEST_FILE}`);
    }
  }
  for (const [origin, roots] of [
    ["root", config.roots],
    ["library", [home.library.path]],
  ] as const) {
    for (const root of roots) {
      for (const path of await childFolders(root)) {
        const candidate = await readCandidate(path, origin, root);
        if (candidate) add(candidate);
      }
    }
  }
  return {
    rigs,
    missingRegistered,
    warnings,
    duplicates: [...byUuid.values()].filter(({ others }) => others.length > 0),
    searched: [
      home.library.path,
      ...config.roots,
      ...(config.rigs.length > 0 ? ["registered rigs"] : []),
    ],
  };
}
