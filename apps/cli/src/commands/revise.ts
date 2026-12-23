import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { applyChangeSet, CURRICULUM_FILE, coursePlan, type Rig } from "@learn-rig/contract";
import { reviseOp } from "@learn-rig/runner";
import type { Command } from "commander";
import { loadRigAt } from "../course-text.js";
import { formatChanges, formatOutline, unifiedDiff } from "../curriculum-print.js";
import type { CliIo } from "../main.js";
import { addOpOptions, type OpFlags, runOpCommand } from "../op-command.js";

/** How many topics the change added to a researched course, since nothing was found for them yet. */
function newTopicsLine(before: Rig | undefined, after: Rig, ref: string): string {
  if (before === undefined || !coursePlan(before).researched) {
    return "";
  }
  const known = new Set(before.curriculum?.tracks.flatMap(({ nodes }) => nodes.map((n) => n.id)));
  const { attention } = coursePlan(after);
  const count = attention.filter((a) => a.reason === "no-source" && !known.has(a.topic)).length;
  if (count === 0) {
    return "";
  }
  const topics = count === 1 ? "1 new topic has" : `${count} new topics have`;
  return `${topics} no sources yet. Run \`rig research ${ref}\`.`;
}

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
      let before: Rig | undefined;
      await runOpCommand(io, reviseOp, rigArg, { note }, flags, {
        async beforeRun(rigDir) {
          beforeText = await readFile(join(rigDir, CURRICULUM_FILE), "utf8").catch(() => undefined);
          before = await loadRigAt(rigDir);
        },
        async afterSuccess(rigDir, result) {
          const after = await loadRigAt(rigDir);
          const afterText = await readFile(join(rigDir, CURRICULUM_FILE), "utf8").catch(
            () => undefined,
          );
          const curriculum = after?.curriculum;
          if (after === undefined || curriculum === undefined || afterText === undefined) {
            return undefined;
          }
          const notes = result.tasks.flatMap((task) => task.notes ?? []);
          const notesText =
            notes.length === 0 ? "" : ["Notes:", ...notes.map((line) => `  ${line}`)].join("\n");
          if (before?.curriculum?.status !== "approved") {
            return [
              beforeText === undefined ? "" : unifiedDiff(CURRICULUM_FILE, beforeText, afterText),
              formatOutline(curriculum, "Proposed topic list"),
              notesText,
              newTopicsLine(before, after, rigArg),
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
