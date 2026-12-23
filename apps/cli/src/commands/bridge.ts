import { bridgeAddOp, describePhases, planBridge } from "@learn-rig/runner";
import type { Command } from "commander";
import { loadRigAt } from "../course-text.js";
import type { CliIo } from "../main.js";
import { addOpOptions, type OpFlags, runOpCommand } from "../op-command.js";

interface BridgeAddFlags extends OpFlags {
  readonly label: string;
  readonly familiar?: string;
}

/** `rig bridge add <rig> <bridge> --label <text> [--familiar <text>]`. */
export function registerBridge(program: Command, io: CliIo): void {
  const bridge = program.command("bridge").description("manage a rig's bridges");
  const add = bridge
    .command("add")
    .description(
      "declare a bridge (prior knowledge new concepts are mapped from) and queue its overlays for the levels already written",
    )
    .argument("<rig>", "rig folder or id")
    .argument("<bridge>", "the bridge id, such as `sewing` (lowercase words joined by hyphens)")
    .requiredOption("--label <text>", "the short name learners see, up to 64 characters")
    .option("--familiar <text>", "what the bridge maps from, in a few words (default: the label)");
  addOpOptions(add, { agent: false, shell: io.env.LEARN_RIG_SHELL_JOB === "1" }).action(
    async (rigArg: string, bridgeId: string, flags: BridgeAddFlags) => {
      const args = {
        bridge: bridgeId,
        label: flags.label,
        ...(flags.familiar === undefined ? {} : { familiar: flags.familiar }),
      };
      let queued: string[] = [];
      await runOpCommand(io, bridgeAddOp, rigArg, args, flags, {
        async beforeRun(rigDir) {
          const rig = await loadRigAt(rigDir);
          queued = rig === undefined ? [] : describePhases(planBridge(rig, args));
        },
        async afterSuccess() {
          return queued.length === 0 ? undefined : queued.join("\n");
        },
      });
    },
  );
}
