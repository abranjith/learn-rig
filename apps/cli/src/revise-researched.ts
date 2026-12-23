import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CURRICULUM_FILE,
  coursePlan,
  lessonTopics,
  type ReviseArgs,
  type Rig,
  topicsWithoutSource,
} from "@learn-rig/contract";
import {
  type JobResult,
  type ParentJobResult,
  type ReviseReport,
  reviseOp,
  runParentJob,
} from "@learn-rig/runner";
import { researchReport } from "./commands/research.js";
import { nextAfterRevise, proposedChange } from "./commands/revise.js";
import { loadRigAt } from "./course-text.js";
import type { CliIo } from "./main.js";
import { errorFor, type OpRun, withCliErrors } from "./op-command.js";
import { formatJobSummary } from "./progress.js";
import { runResearchSteps } from "./research-steps.js";

/**
 * `rig revise` on a proposed plan (FEAT-025): one parent job that changes the outline, then finds
 * sources for the topics without any and for those the note asks about. Each step is an ordinary
 * job with its own commits, so a changed outline stays when the research fails.
 */

export interface ResearchedRevise {
  readonly io: CliIo;
  /** How the printed commands name the course. */
  readonly ref: string;
  readonly run: OpRun;
  readonly args: ReviseArgs;
  readonly beforeText: string | undefined;
}

interface Steps {
  readonly outline: JobResult;
  readonly research?: JobResult;
  /** Why the plan is not complete, for the learner; empty when it is. */
  readonly problems: readonly string[];
}

/** The commands that undo the jobs with commits, the newest first. */
function undoLines(jobs: readonly JobResult[]): string[] {
  const saved = jobs.filter(({ commits }) => commits > 0);
  return saved.length < 2
    ? []
    : [
        "To undo this, start with the newest job:",
        ...saved.toReversed().map(({ jobId, op }) => `  rig revert ${jobId}   (${WHAT[op] ?? op})`),
      ];
}
const WHAT: Readonly<Record<string, string>> = {
  research: "the sources",
  revise: "the change to the plan",
};

/** `rig research` for the chapters whose search failed; it redoes one only when it has sources. */
function againCommand(ref: string, rig: Rig, topics: readonly string[]) {
  const bare = new Set(topicsWithoutSource(rig).map(({ node }) => node.id));
  const wanted = lessonTopics(rig.curriculum).filter(({ node }) => topics.includes(node.id));
  return (chapters: readonly string[]): string => {
    const missed = wanted.filter(
      ({ track }) => chapters.length === 0 || chapters.includes(track.id),
    );
    const ids = [...new Set(missed.map(({ track }) => track.id))];
    return missed.every(({ node }) => bare.has(node.id))
      ? `rig research ${ref}`
      : `rig research ${ref}${ids.map((id) => ` --track ${id}`).join("")}`;
  };
}

function jsonResult(result: ParentJobResult<Steps>, rigDir: string, after: Rig | undefined) {
  return {
    jobId: result.jobId,
    op: reviseOp.name,
    opVersion: reviseOp.version,
    rig: result.jobs[0]?.rig ?? { path: rigDir },
    status: result.status,
    exitCode: result.status === "succeeded" ? 0 : 1,
    costUsd: result.costUsd,
    jobs: result.jobs,
    plan: after === undefined ? null : coursePlan(after),
  };
}

export async function runResearchedRevise(input: ResearchedRevise): Promise<void> {
  const { io, ref, run, args, beforeText } = input;
  const { rigDir, env, json } = run;
  const say = (text: string) => {
    if (!json && text !== "") io.stdout.write(`${text}\n`);
  };
  say("Your note, topic titles and summaries may appear in web searches.");
  const { jobId, origin, ...options } = run.options;

  const result = await withCliErrors(() =>
    runParentJob<Steps>(
      {
        op: reviseOp.name,
        opVersion: reviseOp.version,
        rigDir,
        logArgs: args,
        ...(jobId === undefined ? {} : { jobId }),
        ...(origin === undefined ? {} : { origin }),
      },
      env,
      async (child) => {
        const outline = await child(reviseOp, args, options);
        say(formatJobSummary(outline).trimEnd());
        const rig = outline.status === "succeeded" ? await loadRigAt(rigDir) : undefined;
        if (rig === undefined) {
          return { status: outline.status, value: { outline, problems: [] } };
        }
        const requested = (outline.planReport as ReviseReport | undefined)?.requested ?? [];
        const topics = [
          ...new Set([...topicsWithoutSource(rig).map(({ node }) => node.id), ...requested]),
        ];
        if (topics.length === 0) {
          return { status: "succeeded", value: { outline, problems: [] } };
        }
        const { problems, research } = await runResearchSteps({
          child,
          options,
          dir: rigDir,
          ref,
          args: { topics, note: args.note, redo: true },
          again: againCommand(ref, rig, topics),
          say,
        });
        return {
          status: problems.length === 0 ? "succeeded" : "failed",
          value: { outline, problems, ...(research === undefined ? {} : { research }) },
        };
      },
    ),
  );

  const outline = result.jobs[0];
  const saved = outline?.status === "succeeded";
  const after = await loadRigAt(rigDir);
  if (json) {
    io.stdout.write(`${JSON.stringify(jsonResult(result, rigDir, after), null, 2)}\n`);
  }
  if (!saved) {
    throw errorFor(
      outline?.exitCode ?? 1,
      outline?.stop?.message ??
        `revise ${outline?.status ?? result.status}; tasks that failed left the rig unchanged`,
    );
  }
  const afterText = await readFile(join(rigDir, CURRICULUM_FILE), "utf8").catch(() => undefined);
  if (after !== undefined && afterText !== undefined) {
    const research = result.value?.research;
    const parts = [
      ...proposedChange(beforeText, afterText, after, outline),
      ...(research === undefined ? [] : researchReport(after, research)),
      ...undoLines(result.jobs),
      nextAfterRevise(ref),
    ];
    say(parts.filter((part) => part !== "").join("\n"));
  }
  if (result.status !== "succeeded") {
    const problems = result.value?.problems ?? [];
    throw errorFor(
      1,
      [
        problems.length === 0
          ? "The job was stopped. The changed plan is saved."
          : "The changed plan is saved, but its sources are not complete.",
        ...(problems.length === 0
          ? [`To find the missing sources, run rig research ${ref}`]
          : problems),
      ].join("\n"),
    );
  }
}
