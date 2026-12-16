import { fileURLToPath } from "node:url";
import { toPathPlatform } from "@learn-rig/contract/node";
import {
  ensureHome,
  type HomeContext,
  readConfig,
  resolveHome,
  resolveLibrary,
} from "@learn-rig/store";
import type { CliIo } from "./main.js";

/** The installed CLI package's folder (from `src/` or `dist/`): the home may never be inside it. */
export const CLI_INSTALL_DIR = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");

const homes = new WeakMap<CliIo, Promise<HomeContext>>();

/**
 * The learn-rig home for this invocation, created on first use (plan §1). Cached per `io`, so
 * the `preAction` hook and the command share one snapshot; commands that change the config
 * re-read it.
 */
export function homeFor(io: CliIo): Promise<HomeContext> {
  let home = homes.get(io);
  if (home === undefined) {
    home = ensureHome({ env: io.env, homedir: io.homedir, installDir: CLI_INSTALL_DIR });
    homes.set(io, home);
  }
  return home;
}

/** Resolves a rig library from optional config without initializing the home. */
export async function readRigLibrary(
  io: CliIo,
): Promise<Pick<HomeContext, "config" | "home" | "library" | "platform">> {
  const platform = toPathPlatform(process.platform);
  const home = resolveHome(io.env, io.homedir, platform);
  const config = await readConfig(home.path, platform);
  const library = resolveLibrary({
    env: io.env,
    home: home.path,
    platform,
    ...(config.library === undefined ? {} : { setting: config.library }),
  });
  return { config, home, library, platform };
}
