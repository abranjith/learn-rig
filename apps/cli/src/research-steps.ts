import { previewUpdate, type ResearchArgs, type Rig } from "@learn-rig/contract";
import {
  agreedNames,
  hasOwnSources,
  type JobOptions,
  type JobResult,
  type RunChild,
  researchOp,
} from "@learn-rig/runner";
import { notesFailure } from "./commands/research.js";
import { loadRigAt } from "./course-text.js";
import { refusable } from "./op-command.js";
import { formatJobSummary } from "./progress.js";

/**
 * The research that follows an outline in one parent job (FEAT-024, FEAT-025): a search on the
 * web, then the learner's own notes in a run of their own without web access.
 */

/** Chapters of a research job that were not saved. */
export function unsavedChapters(result: JobResult): string[] {
  return result.tasks
    .filter(({ status }) => status === "failed" || status === "cancelled")
    .map(({ id }) => id);
}

export interface ResearchSteps {
  readonly child: RunChild;
  readonly options: Omit<JobOptions, "jobId" | "origin" | "parent">;
  readonly dir: string;
  /** How the printed commands name the course. */
  readonly ref: string;
  readonly args: Partial<
    Pick<ResearchArgs, "topics" | "note" | "redo" | "pending" | "keepPrivate">
  >;
  /** The command that finds the sources a search did not save, from the chapters it missed. */
  readonly again: (chapters: readonly string[]) => string;
  readonly say: (text: string) => void;
}

/** Runs both steps. Returns why the course is not complete, for the learner; empty when it is. */
export async function runResearchSteps(input: ResearchSteps): Promise<{
  readonly problems: readonly string[];
  readonly research?: JobResult;
}> {
  const { child, options, dir, ref, args: given, again, say } = input;
  const { keepPrivate, ...args } = given;
  const pending = args.pending === true;
  const problems: string[] = [];
  // The names come from the learner's earlier answer and from the outline step of this command.
  const start = await loadRigAt(dir);
  const names =
    start === undefined ? {} : await agreedNames(start, { for: "sources", pending }, keepPrivate);
  const research = await refusable(() =>
    child(researchOp, { ...args, ...names, mode: "open" }, options),
  );
  const saved = await loadRigAt(dir);
  const rig = saved === undefined || !pending ? saved : previewUpdate(saved).after;
  let stopped = false;
  if (typeof research === "string") {
    problems.push(research, `To find the sources, run ${again([])}`);
  } else {
    say(formatJobSummary(research).trimEnd());
    stopped = research.stop !== undefined || research.status === "cancelled";
    if (research.status !== "succeeded") {
      if (research.stop !== undefined) problems.push(research.stop.message);
      const chapters = unsavedChapters(research);
      problems.push(
        pending
          ? `No sources yet for: ${titlesOf(rig, chapters)}. Try again with \`${again(chapters)}\`.`
          : `These chapters have no new sources: ${titlesOf(rig, chapters)}. To try again, run ${again(chapters)}`,
      );
    }
  }
  // The notes don't depend on what the search found; nothing starts after a stop.
  if (!stopped && rig !== undefined && hasOwnSources(rig)) {
    const notes = await refusable(() => child(researchOp, { ...args, mode: "notes" }, options));
    if (typeof notes !== "string") say(formatJobSummary(notes).trimEnd());
    problems.push(...(notesFailure(notes, rig, ref, undefined, pending) ?? []));
  }
  return { problems, ...(typeof research === "string" ? {} : { research }) };
}

function titlesOf(rig: Rig | undefined, chapters: readonly string[]): string {
  const titles = new Map(rig?.curriculum?.tracks.map(({ id, title }) => [id, title]));
  return chapters.map((id) => titles.get(id) ?? id).join(", ");
}
