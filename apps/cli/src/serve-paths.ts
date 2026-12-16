import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { RigCommand } from "@learn-rig/server";
import { PreconditionError } from "./errors.js";
import type { CliIo } from "./main.js";

export async function resolveWebDist(io: CliIo): Promise<string> {
  const dir = io.env.LEARN_RIG_WEB_DIST
    ? resolve(io.cwd, io.env.LEARN_RIG_WEB_DIST)
    : fileURLToPath(new URL("../../web/dist/", import.meta.url));
  if (!(await stat(resolve(dir, "index.html")).catch(() => undefined))?.isFile()) {
    throw new PreconditionError(
      "the shell is not built: run pnpm build (or set LEARN_RIG_WEB_DIST)",
    );
  }
  return dir;
}

/** Uses Node's actual executable and loader flags, including when running the CLI from source. */
export function resolveRigCommand(): RigCommand {
  const entry = fileURLToPath(
    new URL(import.meta.url.endsWith(".ts") ? "./bin.ts" : "./bin.js", import.meta.url),
  );
  const flags = process.execArgv.map((arg, index, all) => {
    const loader = /^(--import|--require)=([.][\\/].+)$/.exec(arg);
    if (loader?.[1] && loader[2]) return `${loader[1]}=${resolve(process.cwd(), loader[2])}`;
    if (
      index > 0 &&
      ["--import", "--require", "-r"].includes(all[index - 1] ?? "") &&
      /^\.{1,2}[\\/]/.test(arg)
    ) {
      return resolve(process.cwd(), arg);
    }
    return arg;
  });
  return { file: process.execPath, args: [...flags, entry] };
}
