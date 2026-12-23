import {
  type PlanEditArgs,
  type ResearchArgs,
  type Rig,
  shortTopics,
  waitingSites,
} from "@learn-rig/contract";
import {
  type DryRunResult,
  dryRunJob,
  hasOwnSources,
  type JobResult,
  PLANNED_SINCE,
  planEditOp,
  researchOp,
  researchRangeProblem,
  runJob,
} from "@learn-rig/runner";
import type { Command } from "commander";
import { loadRigAt } from "../course-text.js";
import { UsageError } from "../errors.js";
import type { CliIo } from "../main.js";
import {
  addOpOptions,
  errorFor,
  type OpFlags,
  prepareOpRun,
  refusable,
  withCliErrors,
} from "../op-command.js";
import { formatDryRun, formatJobSummary } from "../progress.js";

interface ResearchFlags extends OpFlags {
  readonly track?: string[];
}

const SEARCH_NOTICE = "Topic titles and summaries may appear in web searches.";
const RAISE: PlanEditArgs = { edits: [{ type: "contract-range", range: `^${PLANNED_SINCE}` }] };

async function loadCourse(rigDir: string, rigArg: string): Promise<Rig> {
  const rig = await loadRigAt(rigDir);
  if (rig === undefined) {
    throw new UsageError(`could not load ${rigArg}; run rig validate ${rigArg}`);
  }
  return rig;
}

/** The course's titles by chapter and topic id. */
function titlesOf(rig: Rig): Map<string, string> {
  return new Map(
    (rig.curriculum?.tracks ?? []).flatMap((track) => [
      [track.id, track.title] as const,
      ...track.nodes.map((node) => [node.id, node.title] as const),
    ]),
  );
}

const list = (heading: string, lines: readonly string[]) =>
  lines.length === 0 ? [] : [heading, ...lines.map((line) => `  ${line}`)];

/** One line per chapter, then what still needs the learner. */
export function researchReport(rig: Rig, result: JobResult): string[] {
  const titles = titlesOf(rig);
  const short = new Set(shortTopics(rig));
  const chapters = result.tasks.map((task) => {
    const title = titles.get(task.id) ?? task.id;
    return task.status === "succeeded" || task.status === "skipped"
      ? `${title}: saved`
      : `${title}: not saved (${task.error?.message ?? "stopped before it finished"})`;
  });
  return [
    ...list("Chapters:", chapters),
    ...list(
      "Topics that need more sources:",
      [...short].map((id) => titles.get(id) ?? id),
    ),
    ...list(
      "Sites waiting for approval:",
      waitingSites(rig).map(({ site }) => site),
    ),
  ];
}

/** The command that researches again what a run did not save. */
export function retryCommand(rigArg: string, args: ResearchArgs, result: JobResult): string {
  const unsaved = result.tasks.filter(
    ({ status }) => status === "failed" || status === "cancelled",
  );
  const tracks = args.redo ? unsaved.map(({ id }) => ` --track ${id}`).join("") : "";
  return `rig research ${rigArg}${tracks}`;
}

/** The notes pass for the chapters a search covered; undefined when it covered none. */
function notesArgs(
  args: ResearchArgs,
  tasks: readonly { readonly id: string }[],
): ResearchArgs | undefined {
  return tasks.length === 0
    ? undefined
    : { mode: "notes", redo: args.redo, tracks: tasks.map(({ id }) => id) };
}

/** Why the learner's notes were not matched, and what to do; undefined when they were. */
export function notesFailure(
  notes: JobResult | string | undefined,
  rig: Rig | undefined,
  rigArg: string,
  covered?: ResearchArgs,
): string[] | undefined {
  if (notes === undefined || (typeof notes !== "string" && notes.exitCode === 0)) {
    return undefined;
  }
  const failed =
    typeof notes === "string"
      ? (covered?.tracks ?? [])
      : notes.tasks
          .filter(({ status }) => status === "failed" || status === "cancelled")
          .map(({ id }) => id);
  const titles = rig === undefined ? new Map<string, string>() : titlesOf(rig);
  const reason = typeof notes === "string" ? notes : notes.stop?.message;
  const chapters = failed.map((id) => titles.get(id) ?? id).join(", ");
  const tracks = failed.map((id) => ` --track ${id}`).join("") || " --track <chapter>";
  return [
    ...(reason === undefined ? [] : [reason]),
    `Your own notes were not matched${chapters === "" ? "" : ` for: ${chapters}`}. To research a chapter again with your notes, run rig research ${rigArg}${tracks}`,
  ];
}

async function research(rigArg: string, flags: ResearchFlags, io: CliIo): Promise<void> {
  const run = await prepareOpRun(io, { agent: true }, rigArg, flags);
  if (run === undefined) {
    return;
  }
  const { rigDir, env, options, json } = run;
  const say = (...lines: readonly string[]) => {
    if (!json && lines.length > 0) io.stdout.write(`${lines.join("\n")}\n`);
  };
  const rig = await loadCourse(rigDir, rigArg);
  const chapters = (rig.curriculum?.tracks ?? []).filter(({ retired }) => !retired);
  const tracks = [...new Set(flags.track ?? [])];
  const unknown = tracks.filter((id) => !chapters.some((chapter) => chapter.id === id));
  if (unknown.length > 0) {
    throw new UsageError(
      `the course has no chapter ${unknown.map((id) => `"${id}"`).join(", ")}; its chapters are ${chapters.map(({ id }) => id).join(", ")}`,
    );
  }
  const args: ResearchArgs = {
    mode: "open",
    redo: tracks.length > 0,
    ...(tracks.length === 0 ? {} : { tracks }),
  };
  const own = hasOwnSources(rig);
  const report = (jobs: readonly (JobResult | DryRunResult)[], after: Rig) => {
    if (json) {
      const summary = {
        jobs,
        shortTopics: shortTopics(after),
        waitingSites: waitingSites(after).map(({ site }) => site),
      };
      io.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    }
  };
  if (!args.redo && shortTopics(rig).length === 0) {
    report([], rig);
    say(
      "Every topic has sources.",
      `To research a chapter again, run rig research ${rigArg} --track <chapter>.`,
    );
    return;
  }

  say(SEARCH_NOTICE);
  const range = researchRangeProblem(rig);
  const raise = range !== undefined;
  if (raise || flags.dryRun === true) {
    // Nothing is changed for a run that could not start.
    const dry = await withCliErrors(() =>
      dryRunJob(researchOp, rigDir, args, options, env, raise ? [range] : []),
    );
    if (flags.dryRun === true) {
      const { jobId: _jobId, ...rest } = options;
      const edit = raise ? [await dryRunJob(planEditOp, rigDir, RAISE, rest, env)] : [];
      const covered = own ? notesArgs(args, dry.tasks) : undefined;
      const { jobId: _id, ...forNotes } = options;
      const notes =
        covered === undefined
          ? []
          : [await dryRunJob(researchOp, rigDir, covered, forNotes, env, raise ? [range] : [])];
      report([...edit, dry, ...notes], rig);
      say(...[...edit, dry, ...notes].map((planned) => formatDryRun(planned).trimEnd()));
      if (dry.exitCode !== 0) {
        throw errorFor(dry.exitCode, "the dry run found problems; a real run would not start");
      }
      return;
    }
    if (dry.exitCode !== 0) {
      throw errorFor(dry.exitCode, dry.problems.join("\n"));
    }
  }

  const jobs: JobResult[] = [];
  if (raise) {
    // The job id the shell chose belongs to the research job.
    const { jobId: _jobId, ...rest } = options;
    const edited = await withCliErrors(() => runJob(planEditOp, rigDir, RAISE, rest, env));
    jobs.push(edited);
    say(formatJobSummary(edited).trimEnd());
    if (edited.exitCode !== 0) {
      report(jobs, rig);
      throw errorFor(edited.exitCode, edited.stop?.message ?? "the contract range was not raised");
    }
  }
  const result = await withCliErrors(() => runJob(researchOp, rigDir, args, options, env));
  jobs.push(result);
  say(formatJobSummary(result).trimEnd());
  // Nothing more starts once the user or a limit stopped the search.
  const covered =
    own && result.stop === undefined && result.status !== "cancelled"
      ? notesArgs(args, result.tasks)
      : undefined;
  let notes: JobResult | string | undefined;
  if (covered !== undefined) {
    const { jobId: _jobId, ...rest } = options;
    notes = await refusable(() => runJob(researchOp, rigDir, covered, rest, env));
    if (typeof notes !== "string") {
      jobs.push(notes);
      say(formatJobSummary(notes).trimEnd());
    }
  }
  const after = await loadCourse(rigDir, rigArg);
  report(jobs, after);
  say(...researchReport(after, result));
  const notesProblem = notesFailure(notes, after, rigArg, covered);
  if (result.exitCode !== 0) {
    const retry = `run \`${retryCommand(rigArg, args, result)}\` to try again`;
    throw errorFor(
      result.exitCode,
      result.stop === undefined
        ? [`some chapters were not saved; ${retry}`, ...(notesProblem ?? [])].join("\n")
        : `${result.stop.message}\n${retry}`,
    );
  }
  if (notesProblem !== undefined) {
    throw errorFor(1, notesProblem.join("\n"));
  }
}

/** `rig research <rig> [--track <id>…]`: finds sources for the course's topics on the web. */
export function registerResearch(program: Command, io: CliIo): void {
  const command = program
    .command("research")
    .description("find sources for the topics that need them, on the web and in your own notes")
    .argument("<rig>", "rig id or folder")
    .option(
      "--track <id>",
      "research every topic of this chapter again (repeatable)",
      (value: string, previous: string[] = []) => [...previous, value],
    );
  addOpOptions(command, { agent: true }).action((rigArg: string, flags: ResearchFlags) =>
    research(rigArg, flags, io),
  );
}
