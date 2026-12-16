import { reviewOp, reviewScope } from "@learn-rig/runner";
import type { Command } from "commander";
import type { CliIo } from "../main.js";
import { addOpOptions, type OpFlags, runOpCommand } from "../op-command.js";

interface ReviewFlags extends OpFlags {
  readonly track?: string;
  readonly node?: string;
  readonly level?: string;
  readonly bridges: boolean;
}

/** `rig review <rig> [--track t] [--node n] [--level L] [--no-bridges]`. */
export function registerReview(program: Command, io: CliIo): void {
  const cmd = program
    .command("review")
    .description(
      "mark the draft layers and bridge overlays in a scope reviewed, in one commit (learner flags are kept)",
    )
    .argument("<rig>", "rig folder or id")
    .option("--track <id>", "only this track")
    .option("--node <id>", "only this node")
    .option("--level <level>", "only this level (L0–L4); leaves overlays alone")
    .option("--no-bridges", "leave bridge overlays alone");
  addOpOptions(cmd, { agent: false, shell: io.env.LEARN_RIG_SHELL_JOB === "1" }).action(
    async (rigArg: string, flags: ReviewFlags) => {
      const args = {
        ...(flags.track === undefined ? {} : { track: flags.track }),
        ...(flags.node === undefined ? {} : { node: flags.node }),
        ...(flags.level === undefined ? {} : { level: flags.level }),
        bridges: flags.bridges,
      };
      await runOpCommand(io, reviewOp, rigArg, args, flags, {
        emptyMessage: `nothing to review in ${reviewScope(args)}`,
      });
    },
  );
}
