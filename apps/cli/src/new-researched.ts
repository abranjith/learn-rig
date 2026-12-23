import { type CoursePlan, coursePlan, newArgsSchema, type Rig } from "@learn-rig/contract";
import {
  type GitConsent,
  hasOwnSources,
  type JobResult,
  newLogArgs,
  newOp,
  type ParentJobResult,
  RESEARCH_BUDGET_USD,
  researchOp,
  runParentJob,
} from "@learn-rig/runner";
import { notesFailure } from "./commands/research.js";
import { levelsLine, loadRigAt, planText } from "./course-text.js";
import { formatProposals } from "./curriculum-print.js";
import type { CliIo } from "./main.js";
import { errorFor, type OpFlags, prepareOpRun, refusable, withCliErrors } from "./op-command.js";
import { formatJobSummary } from "./progress.js";

/**
 * `rig new` with research (FEAT-024): one parent job that writes the outline, finds sources for
 * every chapter, then matches the learner's own notes in a run without web access. Each step is an ordinary job with its own commits, so what is finished stays
 * when a later step fails.
 */

export interface ResearchedInput {
  readonly io: CliIo;
  readonly dir: string;
  /** How the printed commands name the course. */
  readonly ref: string;
  readonly args: unknown;
  readonly flags: OpFlags;
  readonly gitConsent: GitConsent;
}

interface Steps {
  readonly outline: JobResult;
  /** Why the course is not complete, for the learner; undefined when it is. */
  readonly problem?: string;
}

/** What a dry run adds, since chapters exist only once the outline does. */
export function laterSteps(hasNotes: boolean): string {
  return [
    "Then, in jobs of their own:",
    `  find sources on the web for each chapter of the outline, up to $${RESEARCH_BUDGET_USD.toFixed(2)} for each`,
    ...(hasNotes ? ["  match your own notes to the topics, without any web access"] : []),
    "",
  ].join("\n");
}

/** Chapters of a research job that were not saved, by title. */
function unsaved(result: JobResult, rig: Rig | undefined): string[] {
  const titles = new Map(rig?.curriculum?.tracks.map(({ id, title }) => [id, title]));
  return result.tasks
    .filter(({ status }) => status === "failed" || status === "cancelled")
    .map(({ id }) => titles.get(id) ?? id);
}

function jsonResult(result: ParentJobResult<Steps>, plan: CoursePlan | null, dir: string) {
  const rig = result.jobs.find((job) => job.rig.uuid !== undefined)?.rig;
  return {
    jobId: result.jobId,
    op: newOp.name,
    opVersion: newOp.version,
    rig: rig ?? { path: dir },
    status: result.status,
    exitCode: result.status === "succeeded" ? 0 : 1,
    costUsd: result.costUsd,
    jobs: result.jobs,
    plan,
  };
}

export async function runResearchedNew(input: ResearchedInput): Promise<void> {
  const { io, dir, ref, flags, gitConsent } = input;
  const run = await prepareOpRun(io, { agent: true, createsRig: true }, async () => dir, flags, {
    gitConsent,
  });
  if (run === undefined) {
    return;
  }
  const { json, env } = run;
  const say = (text: string) => {
    if (!json) io.stdout.write(`${text}\n`);
  };
  const { jobId, origin, ...options } = run.options;
  const args = newArgsSchema.parse(input.args);
  const again = `rig research ${ref}`;

  const result = await withCliErrors(() =>
    runParentJob<Steps>(
      {
        op: newOp.name,
        opVersion: newOp.version,
        rigDir: dir,
        logArgs: newLogArgs(args),
        ...(jobId === undefined ? {} : { jobId }),
        ...(origin === undefined ? {} : { origin }),
      },
      env,
      async (child) => {
        const outline = await child(newOp, args, options);
        say(formatJobSummary(outline).trimEnd());
        if (outline.status !== "succeeded") {
          return { status: outline.status, value: { outline } };
        }
        const problems: string[] = [];
        const research = await refusable(() => child(researchOp, { mode: "open" }, options));
        const rig = await loadRigAt(dir);
        let stopped = false;
        if (typeof research === "string") {
          problems.push(research, `To find the sources, run ${again}`);
        } else {
          say(formatJobSummary(research).trimEnd());
          stopped = research.stop !== undefined || research.status === "cancelled";
          if (research.status !== "succeeded") {
            if (research.stop !== undefined) problems.push(research.stop.message);
            const chapters = unsaved(research, rig).join(", ");
            problems.push(
              `These chapters have no new sources: ${chapters}. To try again, run ${again}`,
            );
          }
        }
        // The notes don't depend on what the search found; nothing starts after a stop.
        if (!stopped && rig !== undefined && hasOwnSources(rig)) {
          const notes = await refusable(() => child(researchOp, { mode: "notes" }, options));
          if (typeof notes !== "string") say(formatJobSummary(notes).trimEnd());
          problems.push(...(notesFailure(notes, rig, ref) ?? []));
        }
        return problems.length === 0
          ? { status: "succeeded", value: { outline } }
          : { status: "failed", value: { outline, problem: problems.join("\n") } };
      },
    ),
  );

  const outline = result.jobs[0];
  const created = outline?.status === "succeeded" ? await loadRigAt(dir) : undefined;
  if (json) {
    const plan = created === undefined ? null : coursePlan(created);
    io.stdout.write(`${JSON.stringify(jsonResult(result, plan, dir), null, 2)}\n`);
  }
  if (created === undefined) {
    throw errorFor(
      outline?.exitCode ?? 1,
      outline?.stop?.message ??
        `new ${outline?.status ?? result.status}; tasks that failed left the rig unchanged`,
    );
  }
  const { mentor } = created.manifest;
  say(
    [
      "",
      `Created the course at ${dir}`,
      "",
      planText(created, ref).trimEnd(),
      "",
      levelsLine(created.manifest),
      `Mentor: ${mentor.name}: ${mentor.voice}`,
      formatProposals(created.proposals).trimEnd(),
      `Next: ask for changes with \`rig revise ${ref} "<note>"\`, or approve the topics with \`rig approve ${ref}\`. To see this plan again, run \`rig plan ${ref}\`.`,
    ]
      .filter((line, index, lines) => line !== "" || lines[index - 1] !== "")
      .join("\n"),
  );
  if (result.status !== "succeeded") {
    throw errorFor(
      1,
      result.value?.problem ??
        `the job was stopped; the course stays at ${dir}. To find the missing sources, run ${again}`,
    );
  }
}
