import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  applyChangeSet,
  CURRICULUM_FILE,
  type Manifest,
  type Rig,
  waitingSites,
} from "@learn-rig/contract";
import { approveOp } from "@learn-rig/runner";
import type { Command } from "commander";
import { loadRigAt } from "../course-text.js";
import { formatChanges, formatOutline, formatProposals, unifiedDiff } from "../curriculum-print.js";
import type { CliIo } from "../main.js";
import { addOpOptions, type OpFlags, runOpCommand } from "../op-command.js";

/** Warns about planned sites the policy doesn't name: approval doesn't add them yet (FEAT-025). */
function formatWaitingSites(sites: readonly string[]): string {
  return sites.length === 0
    ? ""
    : `Warning: lessons can't read these planned sites yet, because the course's source policy doesn't name them:\n${sites.map((site) => `  ${site}`).join("\n")}\n`;
}

/** The command that starts the rig's first phase. */
export function nextStep(manifest: Manifest, rigArg: string): string {
  const phase = manifest.phases[0];
  if (phase === undefined) {
    return `rig author ${rigArg} --level L0`;
  }
  const parts = [`rig ${phase.op} ${rigArg}`];
  if (phase.args.level !== undefined) {
    parts.push(`--level ${phase.args.level}`);
  }
  if (phase.args.what !== undefined) {
    parts.push(`--what ${phase.args.what}`);
  }
  if (phase.args.tracks?.length === 1) {
    parts.push(`--track ${phase.args.tracks[0]}`);
  }
  return `${parts.join(" ")}   (first phase: ${phase.title})`;
}

/** `rig approve <rig>`: approves the proposed topic list, or applies its pending change set. */
export function registerApprove(program: Command, io: CliIo): void {
  const cmd = program
    .command("approve")
    .description(
      "approve a proposed topic list, or apply its pending change set (from `rig revise`), in one commit",
    )
    .argument("<rig>", "rig folder or id");
  addOpOptions(cmd, { agent: false, shell: io.env.LEARN_RIG_SHELL_JOB === "1" }).action(
    async (rigArg: string, flags: OpFlags) => {
      let before: Rig | undefined;
      let beforeText: string | undefined;
      await runOpCommand(io, approveOp, rigArg, {}, flags, {
        emptyMessage: "the curriculum is already approved; nothing to approve",
        async beforeRun(rigDir) {
          before = await loadRigAt(rigDir);
          beforeText = await readFile(join(rigDir, CURRICULUM_FILE), "utf8").catch(() => undefined);
        },
        async afterDryRun() {
          const curriculum = before?.curriculum;
          if (curriculum?.pendingChangeSet === undefined || beforeText === undefined) {
            return undefined;
          }
          const applied = applyChangeSet(beforeText, curriculum);
          return applied.diagnostics.length > 0
            ? undefined
            : unifiedDiff(CURRICULUM_FILE, beforeText, applied.text);
        },
        async afterSuccess(rigDir) {
          const after = await loadRigAt(rigDir);
          const changeSet = before?.curriculum?.pendingChangeSet;
          if (changeSet !== undefined && beforeText !== undefined && before?.curriculum) {
            const { renames } = applyChangeSet(beforeText, before.curriculum);
            const moved = renames.map(
              (rename) => `  moved nodes/${rename.from}/ to nodes/${rename.to}/\n`,
            );
            return `Applied the change set ("${changeSet.note}"):\n${formatChanges(changeSet.changes)}${moved.join("")}`.trimEnd();
          }
          if (after?.curriculum === undefined) {
            return undefined;
          }
          return [
            formatOutline(after.curriculum, "Approved topic list"),
            formatProposals(after.proposals),
            formatWaitingSites(waitingSites(after)),
            `Next: ${nextStep(after.manifest, rigArg)}`,
          ]
            .filter((part) => part !== "")
            .join("\n");
        },
      });
    },
  );
}
