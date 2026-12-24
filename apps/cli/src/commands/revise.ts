import { readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  CURRICULUM_FILE,
  coursePlan,
  hasPrivateSources,
  type Rig,
  reviseArgsSchema,
  ulidSchema,
} from "@learn-rig/contract";
import { hasOwnSources, type JobResult, RESEARCH_BUDGET_USD, reviseOp } from "@learn-rig/runner";
import type { Command } from "commander";
import { readAnswerFile } from "../answer-file.js";
import { loadRigAt } from "../course-text.js";
import { formatOutline, unifiedDiff } from "../curriculum-print.js";
import { UsageError } from "../errors.js";
import { homeFor } from "../home.js";
import type { CliIo } from "../main.js";
import { addOpOptions, type OpFlags, prepareOpRun, runPreparedOp } from "../op-command.js";
import { plain } from "../plan-print.js";
import { runApprovedRevise } from "../revise-approved.js";
import { runResearchedRevise } from "../revise-researched.js";
import { addNameOptions, type NameFlags } from "../shared-names.js";

interface ReviseFlags extends OpFlags, NameFlags {
  readonly noteFile?: string;
  readonly deepen?: string[];
  readonly to?: string;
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
  return notes.length === 0
    ? ""
    : ["Notes:", ...notes.map((line) => `  ${plain(line)}`)].join("\n");
}

export const nextAfterRevise = (rigArg: string) =>
  `Next: \`rig approve ${rigArg}\` when it looks right, or revise it again.`;

const joined = (parts: readonly string[]) =>
  parts
    .filter((part) => part !== "")
    .join("\n")
    .trimEnd();

const collect = (value: string, previous: string[] = []) => [...previous, value];

/**
 * `rig revise <rig> ["<note>"]` (FEAT-005): the Designer follows the learner's note. A proposed
 * plan is rewritten, and sources are found for its new topics (FEAT-025); an approved one gets
 * changes with their sources, which wait for `rig approve` (FEAT-030).
 */
export function registerRevise(program: Command, io: CliIo): void {
  const cmd = program
    .command("revise")
    .description(
      "change a rig's plan: rewrites a proposed plan, or prepares changes to an approved one for you to review; sources for new topics are found on the web",
    )
    .argument("<rig>", "rig folder or id")
    .option("--note-file <file>", "read and delete a private note from the app")
    .argument("[note]", "what to change, in your own words (optional with --deepen)")
    .option(
      "--deepen <chapter>",
      "plan deeper lessons for this chapter of an approved rig (repeatable)",
      collect,
    )
    .option("--to <depth>", "how deep to go with --deepen, such as L1 (default: the next depth)")
    .option("--no-research", "change the plan without searching the web");
  addNameOptions(cmd);
  addOpOptions(cmd, { agent: true }).action(
    async (rigArg: string, note: string | undefined, flags: ReviseFlags) => {
      if (flags.noteFile !== undefined) {
        if (note !== undefined || !flags.jobId || io.env.LEARN_RIG_SHELL_JOB !== "1")
          throw new UsageError("--note-file is for an app task without a positional note");
        const file = resolve(io.cwd, flags.noteFile);
        const { layout } = await homeFor(io);
        if (
          !ulidSchema.safeParse(flags.jobId).success ||
          file !== join(layout.creating, flags.jobId, "answers.json")
        )
          throw new UsageError("--note-file must belong to this app task");
        try {
          note = (
            await readAnswerFile(io.cwd, file, reviseArgsSchema.pick({ note: true }), "--note-file")
          ).note;
        } finally {
          await rm(file, { force: true });
        }
      }
      const deepen = [...new Set(flags.deepen ?? [])];
      const noResearch = flags.research === false;
      if (note === undefined && deepen.length === 0) {
        throw new UsageError(
          `say what to change, such as rig revise ${rigArg} "Add a chapter on testing", or name a chapter with --deepen`,
        );
      }
      if (flags.to !== undefined && deepen.length === 0) {
        throw new UsageError("--to needs --deepen");
      }
      const run = await prepareOpRun(io, { agent: true }, rigArg, flags);
      if (run === undefined) {
        return;
      }
      const before = await loadRigAt(run.rigDir);
      if (before?.curriculum?.status === "approved") {
        const { to } = flags;
        await runApprovedRevise({
          io,
          ref: rigArg,
          run,
          rig: before,
          note,
          deepen,
          to,
          noResearch,
          flags,
        });
        return;
      }
      const refused = [
        ...(deepen.length === 0 ? [] : ["--deepen"]),
        ...(flags.shareNames === undefined ? [] : ["--share-names"]),
        ...(flags.keepPrivate === undefined ? [] : ["--keep-private"]),
      ];
      if (note === undefined || refused.length > 0) {
        throw new UsageError(
          `${refused.join(" and ")} ${refused.length === 1 ? "is" : "are"} for a rig that is already approved; describe what to change in the note instead`,
        );
      }
      const beforeText = await curriculumAt(run.rigDir);
      const privateDraft = before !== undefined && hasPrivateSources(before);
      if (privateDraft && !noResearch && !flags.json)
        io.stdout.write(
          "This draft uses private sources. The plan will change without the web. Run rig research separately to choose which names to share.\n",
        );
      const args = { note, ...(noResearch || privateDraft ? { noResearch: true } : {}) };
      const researches = !noResearch && !privateDraft && before !== undefined;
      if (researches && flags.dryRun !== true) {
        await runResearchedRevise({ io, ref: rigArg, run, args, beforeText });
        return;
      }
      await runPreparedOp(io, reviseOp, run, args, flags, {
        ...(researches ? { afterDryRun: async () => laterSteps(hasOwnSources(before)) } : {}),
        async afterSuccess(rigDir, result) {
          const after = await loadRigAt(rigDir);
          const afterText = await curriculumAt(rigDir);
          if (after?.curriculum === undefined || afterText === undefined) {
            return undefined;
          }
          return joined([
            ...proposedChange(beforeText, afterText, after, result),
            newTopicsLine(before, after, rigArg),
            nextAfterRevise(rigArg),
          ]);
        },
      });
    },
  );
}
