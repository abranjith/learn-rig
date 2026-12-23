import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { applyChangeSet, CURRICULUM_FILE, coursePlan, type Rig } from "@learn-rig/contract";
import { hasOwnSources, type JobResult, RESEARCH_BUDGET_USD, reviseOp } from "@learn-rig/runner";
import type { Command } from "commander";
import { loadRigAt } from "../course-text.js";
import { formatChanges, formatOutline, unifiedDiff } from "../curriculum-print.js";
import type { CliIo } from "../main.js";
import { addOpOptions, type OpFlags, prepareOpRun, runPreparedOp } from "../op-command.js";
import { runResearchedRevise } from "../revise-researched.js";

interface ReviseFlags extends OpFlags {
  /** `--no-research`. */
  readonly research?: boolean;
}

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

const curriculumAt = (rigDir: string) =>
  readFile(join(rigDir, CURRICULUM_FILE), "utf8").catch(() => undefined);

/** What a dry run adds: the research jobs depend on what the Designer changes. */
function laterSteps(hasNotes: boolean): string {
  return [
    "Then, in jobs of their own, when a topic has no source or your note asks for other ones:",
    `  find sources on the web for these topics, up to $${RESEARCH_BUDGET_USD.toFixed(2)} for each chapter`,
    ...(hasNotes ? ["  match your own notes to these topics, without any web access"] : []),
    "",
  ].join("\n");
}

/** What changed in a proposed plan: the difference, the new outline and the Designer's notes. */
export function proposedChange(
  beforeText: string | undefined,
  afterText: string,
  after: Rig,
  result: JobResult,
): string[] {
  if (after.curriculum === undefined) return [];
  return [
    beforeText === undefined ? "" : unifiedDiff(CURRICULUM_FILE, beforeText, afterText),
    formatOutline(after.curriculum, "Proposed topic list"),
    notesText(result),
  ];
}

function notesText(result: JobResult): string {
  const notes = result.tasks.flatMap((task) => task.notes ?? []);
  return notes.length === 0 ? "" : ["Notes:", ...notes.map((line) => `  ${line}`)].join("\n");
}

export const nextAfterRevise = (rigArg: string) =>
  `Next: \`rig approve ${rigArg}\` when it looks right, or revise it again.`;

const joined = (parts: readonly string[]) =>
  parts
    .filter((part) => part !== "")
    .join("\n")
    .trimEnd();

/**
 * `rig revise <rig> "<note>"` (FEAT-005): the Designer follows the learner's note. A proposed
 * plan is rewritten, and sources are found for its new topics (FEAT-025); an approved one gets a
 * pending change set for `rig approve`.
 */
export function registerRevise(program: Command, io: CliIo): void {
  const cmd = program
    .command("revise")
    .description(
      "ask the Designer to change a rig's design: rewrites a proposed plan and finds sources for its new topics, or proposes a change set for an approved one",
    )
    .argument("<rig>", "rig folder or id")
    .argument("<note>", "what to change, in your own words")
    .option("--no-research", "change a proposed plan without searching the web");
  addOpOptions(cmd, { agent: true }).action(
    async (rigArg: string, note: string, flags: ReviseFlags) => {
      const run = await prepareOpRun(io, { agent: true }, rigArg, flags);
      if (run === undefined) {
        return;
      }
      const before = await loadRigAt(run.rigDir);
      const beforeText = await curriculumAt(run.rigDir);
      const args = { note, ...(flags.research === false ? { noResearch: true } : {}) };
      const researches =
        flags.research !== false &&
        before !== undefined &&
        before.curriculum?.status !== "approved";
      if (researches && flags.dryRun !== true) {
        await runResearchedRevise({ io, ref: rigArg, run, args, beforeText });
        return;
      }
      await runPreparedOp(io, reviseOp, run, args, flags, {
        ...(researches ? { afterDryRun: async () => laterSteps(hasOwnSources(before)) } : {}),
        async afterSuccess(rigDir, result) {
          const after = await loadRigAt(rigDir);
          const afterText = await curriculumAt(rigDir);
          const curriculum = after?.curriculum;
          if (after === undefined || curriculum === undefined || afterText === undefined) {
            return undefined;
          }
          if (before?.curriculum?.status !== "approved") {
            return joined([
              ...proposedChange(beforeText, afterText, after, result),
              newTopicsLine(before, after, rigArg),
              nextAfterRevise(rigArg),
            ]);
          }
          const pending = curriculum.pendingChangeSet;
          if (pending === undefined) {
            return undefined;
          }
          const applied = applyChangeSet(afterText, curriculum);
          return joined([
            `Proposed change set ("${pending.note}"):`,
            formatChanges(pending.changes).trimEnd(),
            beforeText === undefined || applied.diagnostics.length > 0
              ? ""
              : `${CURRICULUM_FILE} after approval:\n${unifiedDiff(CURRICULUM_FILE, beforeText, applied.text)}`,
            notesText(result),
            `Run \`rig approve ${rigArg}\` to apply it, or \`rig revert ${result.jobId}\` to drop it.`,
          ]);
        },
      });
    },
  );
}
