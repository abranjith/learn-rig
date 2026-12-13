import { fileURLToPath } from "node:url";
import { ensureHome, type HomeContext } from "@learn-rig/store";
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
