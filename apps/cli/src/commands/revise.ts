import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { applyChangeSet, CURRICULUM_FILE } from "@learn-rig/contract";
import { reviseOp } from "@learn-rig/runner";
import type { Command } from "commander";
import { formatChanges, formatOutline, unifiedDiff } from "../curriculum-print.js";
import type { CliIo } from "../main.js";
import { addOpOptions, type OpFlags, runOpCommand } from "../op-command.js";
import { loadRigAt } from "./approve.js";

/**
 * `rig revise <rig> "<note>"` (FEAT-005): the Designer follows the learner's note. A proposed
 * topic list is rewritten; an approved one gets a pending change set for `rig approve`.
 */
export function registerRevise(program: Command, io: CliIo): void {
  const cmd = program
    .command("revise")
    .description(
      "ask the Designer to change a rig's design: rewrites a proposed topic list, or proposes a change set for an approved one",
    )
    .argument("<rig>", "rig folder or id")
    .argument("<note>", "what to change, in your own words");
  addOpOptions(cmd, { agent: true }).action(
    async (rigArg: string, note: string, flags: OpFlags) => {
      let beforeText: string | undefined;
      let wasApproved = false;
      await runOpCommand(io, reviseOp, rigArg, { note }, flags, {
        async beforeRun(rigDir) {
          beforeText = await readFile(join(rigDir, CURRICULUM_FILE), "utf8").catch(() => undefined);
          wasApproved = (await loadRigAt(rigDir))?.curriculum?.status === "approved";
        },
        async afterSuccess(rigDir, result) {
          const after = await loadRigAt(rigDir);
          const afterText = await readFile(join(rigDir, CURRICULUM_FILE), "utf8").catch(
            () => undefined,
          );
          const curriculum = after?.curriculum;
          if (curriculum === undefined || afterText === undefined) {
            return undefined;
          }
          const notes = result.tasks.flatMap((task) => task.notes ?? []);
          const notesText =
            notes.length === 0
              ? ""
              : ["Notes from the Designer:", ...notes.map((line) => `  ${line}`)].join("\n");
          if (!wasApproved) {
            return [
              beforeText === undefined ? "" : unifiedDiff(CURRICULUM_FILE, beforeText, afterText),
              formatOutline(curriculum, "Proposed topic list"),
              notesText,
              `Next: \`rig approve ${rigArg}\` when it looks right, or revise it again.`,
            ]
              .filter((part) => part !== "")
              .join("\n")
              .trimEnd();
          }
          const pending = curriculum.pendingChangeSet;
          if (pending === undefined) {
            return undefined;
          }
          const applied = applyChangeSet(afterText, curriculum);
          return [
            `Proposed change set ("${pending.note}"):`,
            formatChanges(pending.changes).trimEnd(),
            beforeText === undefined || applied.diagnostics.length > 0
              ? ""
              : `${CURRICULUM_FILE} after approval:\n${unifiedDiff(CURRICULUM_FILE, beforeText, applied.text)}`,
            notesText,
            `Run \`rig approve ${rigArg}\` to apply it, or \`rig revert ${result.jobId}\` to drop it.`,
          ]
            .filter((part) => part !== "")
            .join("\n")
            .trimEnd();
        },
      });
    },
  );
}
