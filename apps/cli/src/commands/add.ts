import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { registerRig } from "@learn-rig/store";
import { UsageError } from "../errors.js";
import { homeFor } from "../home.js";
import type { CommandRegistrar } from "../main.js";

export const registerAdd: CommandRegistrar = (program, io) => {
  program
    .command("add")
    .description("register a rig folder")
    .argument("<path>")
    .action(async (path: string) => {
      const ctx = await homeFor(io);
      const result = await registerRig(ctx, resolve(io.cwd, path));
      switch (result.status) {
        case "not_a_rig":
          throw new UsageError(`${result.path}: ${result.message}`);
        case "duplicate_uuid":
          throw new UsageError(`the rig uuid ${result.uuid} is already used by ${result.other}`);
        case "already_found":
          io.stdout.write(`already discovered at ${result.path}\n`);
          return;
        case "already_registered":
          io.stdout.write(`already registered at ${result.path}\n`);
          return;
        case "registered":
          io.stdout.write(
            `registered ${result.manifest.id} ${JSON.stringify(result.manifest.title)} at ${result.path}\n`,
          );
          if (!result.insideGitRepository) {
            io.stderr.write(
              "warning: this folder is not inside a git repository: ops will ask for --git-init (see rig config set git-init)\n",
            );
          }
          if (existsSync(join(ctx.home.path, "learn-rig.db"))) {
            io.stdout.write("the shell picks it up on its next index rebuild\n");
          }
      }
    });
};
