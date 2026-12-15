import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { humanIdSchema } from "@learn-rig/contract";
import { findRigRoot } from "@learn-rig/contract/node";
import type { Config, HomeContext } from "@learn-rig/store";
import { UsageError } from "./errors.js";
import { homeFor } from "./home.js";
import type { CliIo } from "./main.js";
import { discoverRigs } from "./rigs.js";

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Finds the rig a command names. An existing path (the rig folder or its `rig.yaml`) wins;
 * otherwise a rig id is looked up in the library, the extra roots and the registered rigs.
 * Several rigs with that id, or none, is a usage error (exit 2).
 */
export async function resolveRig(
  arg: string,
  io: CliIo,
  config: Config,
  library?: Pick<HomeContext, "library" | "platform">,
): Promise<string> {
  const path = resolve(io.cwd, arg);
  if (await exists(path)) {
    const root = await findRigRoot(path);
    if (root === undefined) {
      throw new UsageError(`no rig.yaml in ${path}`);
    }
    return root;
  }
  if (!humanIdSchema.safeParse(arg).success) {
    throw new UsageError(`no such folder: ${path}`);
  }
  const home = library ?? (await homeFor(io));
  const found = await discoverRigs(home, config);
  for (const warning of found.warnings) {
    io.stderr.write(`warning: ${warning}\n`);
  }
  const matches = found.rigs.filter((rig) => rig.manifest?.id === arg);
  if (matches.length === 1 && matches[0] !== undefined) {
    return matches[0].path;
  }
  if (matches.length > 1) {
    throw new UsageError(
      `${matches.length} rigs share the id "${arg}"; pass a path instead:\n${matches
        .map((rig) => `  ${rig.path}`)
        .join("\n")}`,
    );
  }
  throw new UsageError(
    `no rig with the id "${arg}" and no folder named "${arg}". Searched: ${found.searched.join(", ")}`,
  );
}
