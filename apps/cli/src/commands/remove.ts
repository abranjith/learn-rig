import { resolve } from "node:path";
import { pathKey, unregisterRig } from "@learn-rig/store";
import { UsageError } from "../errors.js";
import { homeFor } from "../home.js";
import type { CommandRegistrar } from "../main.js";
import { resolveRig } from "../resolve-rig.js";

export const registerRemove: CommandRegistrar = (program, io) => {
  program
    .command("remove")
    .description("unregister a rig and keep its files")
    .argument("<rig>")
    .action(async (rig: string) => {
      const ctx = await homeFor(io);
      const absolute = resolve(io.cwd, rig);
      const key = pathKey(ctx.platform, absolute);
      const listed = ctx.config.rigs.find((path) => pathKey(ctx.platform, resolve(path)) === key);
      const path = listed ?? (await resolveRig(rig, io, ctx.config, ctx));
      const result = await unregisterRig(ctx, path);
      if (result.status === "not_registered") throw new UsageError(result.message);
      io.stdout.write(`unregistered ${result.path} (its files are kept)\n`);
    });
};
