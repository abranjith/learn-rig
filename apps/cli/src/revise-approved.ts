import {
  applyPlanEdits,
  courseUpdate,
  type DeepenEdit,
  FIELD_SINCE,
  hasPrivateSources,
  lessonTopics,
  type NamesAgreement,
  type OpenWebScope,
  previewUpdate,
  type ReviseArgs,
  type Rig,
  rangeExcludesBefore,
  reviseArgsSchema,
} from "@learn-rig/contract";
import {
  agreedNames,
  type DryRunResult,
  dryRunJob,
  hasOwnSources,
  type JobResult,
  type ParentJobResult,
  planEditOp,
  RESEARCH_BUDGET_USD,
  reviseOp,
  runParentJob,
  topicsToResearch,
} from "@learn-rig/runner";
import { RAISED, raiseTo } from "./commands/research.js";
import { loadRigAt } from "./course-text.js";
import type { CliIo } from "./main.js";
import { canPrompt, errorFor, type OpFlags, type OpRun, withCliErrors } from "./op-command.js";
import { plain } from "./plan-print.js";
import { formatDryRun, formatJobSummary } from "./progress.js";
import { runResearchSteps, unsavedChapters } from "./research-steps.js";
import { type NameFlags, nameLines, settleNames } from "./shared-names.js";
import { formatUpdate, readyLines } from "./update-print.js";

/**
 * `rig revise` on an approved course (FEAT-030): one parent job that works out the changes, plans
 * deeper lessons and finds sources for them. Nothing in the course changes until `rig approve`.
 */

export interface ApprovedRevise {
  readonly io: CliIo;
  /** How the printed commands name the course. */
  readonly ref: string;
  readonly run: OpRun;
  readonly rig: Rig;
  readonly note?: string | undefined;
  /** Chapters to go deeper in; empty for none. */
  readonly deepen: readonly string[];
  readonly to?: string | undefined;
  readonly noResearch: boolean;
  readonly flags: OpFlags & NameFlags;
}

interface Steps {
  /** Why the changes are not complete, for the learner; empty when they are. */
  readonly problems: readonly string[];
  readonly research?: JobResult;
  /** The step that failed, when no changes were saved. */
  readonly failed?: JobResult;
}

const quoted = (note: string) => `"${plain(note).replace(/(["\\$`])/g, "\\$1")}"`;

/** The command the learner typed, to repeat it with more flags. */
function commandOf({ ref, note, deepen, to, noResearch }: ApprovedRevise): string {
  return [
    "rig revise",
    ref,
    ...(note === undefined ? [] : [quoted(note)]),
    ...deepen.map((id) => `--deepen ${id}`),
    ...(to === undefined ? [] : [`--to ${to}`]),
    ...(noResearch ? ["--no-research"] : []),
  ].join(" ");
}

function deepenEdit({ deepen, to, noResearch }: ApprovedRevise): DeepenEdit | undefined {
  return deepen.length === 0
    ? undefined
    : {
        type: "deepen",
        tracks: [...deepen],
        ...(to === undefined ? {} : { to }),
        ...(noResearch ? { noResearch } : {}),
      };
}

/** The course the names come from: with deeper lessons planned, when that is the first step. */
function namesOf(input: ApprovedRevise, edit: DeepenEdit | undefined): [Rig, OpenWebScope] {
  if (edit === undefined) return [input.rig, { for: "outline" }];
  const { next, problems } = applyPlanEdits(input.rig, [edit]);
  if (next === undefined) {
    throw errorFor(2, problems.map(({ message }) => message).join("\n"));
  }
  return input.note === undefined
    ? [next, { for: "sources", pending: true }]
    : [input.rig, { for: "outline" }];
}

/** What each step would do, and what it may cost. */
function stepLines(input: ApprovedRevise, raises: boolean, budgetUsd: number): string[] {
  const { rig, note, deepen, noResearch } = input;
  const steps = [
    ...(raises ? ["update the rig to Rig Contract 1.4 so it can hold planned changes"] : []),
    ...(note === undefined
      ? []
      : [
          `work out the changes ${noResearch ? "from the rig's own sources" : "with web research"}, up to $${budgetUsd.toFixed(2)}`,
        ]),
    ...(deepen.length === 0 ? [] : [`plan deeper lessons for ${deepen.join(", ")}`]),
    ...(noResearch
      ? []
      : [
          `find sources on the web for new and deeper topics, up to $${RESEARCH_BUDGET_USD.toFixed(2)} for each chapter`,
          ...(hasOwnSources(rig)
            ? ["match your own notes to these topics, without any web access"]
            : []),
        ]),
  ];
  return [
    "Would run these steps:",
    ...steps.map((step, index) => `  ${index + 1}. ${step}`),
    "Nothing in the rig changes until you approve the result.",
  ];
}

function jsonResult(
  result: ParentJobResult<Steps>,
  rigDir: string,
  update: ReturnType<typeof courseUpdate>,
) {
  const failed = result.value?.failed;
  return {
    jobId: result.jobId,
    op: reviseOp.name,
    opVersion: reviseOp.version,
    rig: result.jobs[0]?.rig ?? { path: rigDir },
    status: result.status,
    exitCode: result.status === "succeeded" ? 0 : (failed?.exitCode ?? 1),
    costUsd: result.costUsd,
    jobs: result.jobs,
    update,
  };
}

/** The chapters whose search failed, or every chapter that still needs sources. */
function againCommand(ref: string, rig: Rig) {
  const { after } = previewUpdate(rig);
  const short = new Set(topicsToResearch(rig, true));
  return (chapters: readonly string[]): string => {
    const needed = lessonTopics(after.curriculum).filter(({ node }) => short.has(node.id));
    const ids = chapters.length > 0 ? chapters : [...new Set(needed.map(({ track }) => track.id))];
    return `rig research ${ref} --pending${ids.map((id) => ` --track ${id}`).join("")}`;
  };
}

export async function runApprovedRevise(input: ApprovedRevise): Promise<void> {
  const { io, ref, run, rig, note, noResearch, flags } = input;
  const { rigDir, env, json } = run;
  const say = (text: string) => {
    if (!json && text !== "") io.stdout.write(`${text}\n`);
  };
  if (note !== undefined) {
    const parsed = reviseArgsSchema.safeParse({ note });
    if (!parsed.success) {
      throw errorFor(2, parsed.error.issues.map(({ message }) => message).join("\n"));
    }
  }
  const edit = deepenEdit(input);
  const [named, scope] = namesOf(input, edit);
  const raises = !rangeExcludesBefore(rig.manifest.contract, FIELD_SINCE.update);
  const { jobId, origin, ...options } = run.options;
  const reviseArgs = (names: NamesAgreement): ReviseArgs => ({
    note: note ?? "",
    ...(noResearch ? { noResearch } : names),
  });

  if (flags.dryRun === true) {
    const names = noResearch ? {} : await agreedNames(named, scope, flags.keepPrivate);
    const range = `planned changes need the contract range \`^${FIELD_SINCE.update}\`; run \`rig revise\`, which raises it first`;
    const planned: DryRunResult[] = [
      ...(raises
        ? [await dryRunJob(planEditOp, rigDir, raiseTo(FIELD_SINCE.update), options, env)]
        : []),
      ...(note === undefined
        ? []
        : [
            await dryRunJob(
              reviseOp,
              rigDir,
              reviseArgs(names),
              options,
              env,
              raises ? [range] : [],
            ),
          ]),
      ...(edit === undefined || note !== undefined
        ? []
        : [await dryRunJob(planEditOp, rigDir, { edits: [edit] }, options, env)]),
    ];
    if (json) {
      io.stdout.write(`${JSON.stringify({ jobs: planned }, null, 2)}\n`);
    } else {
      const budget = planned.find(({ op }) => op === reviseOp.name)?.settings?.budgetUsd ?? 0;
      say(planned.map((result) => formatDryRun(result).trimEnd()).join("\n"));
      if (!noResearch && hasPrivateSources(named)) {
        say(nameLines(named, scope, flags).join("\n"));
      }
      say(stepLines(input, raises, budget).join("\n"));
    }
    const bad = planned.find(({ exitCode }) => exitCode !== 0);
    if (bad !== undefined) {
      throw errorFor(bad.exitCode, "the dry run found problems; a real run would not start");
    }
    return;
  }

  const names = noResearch
    ? {}
    : await settleNames({
        io,
        rig: named,
        scope,
        flags,
        interactive: canPrompt(io, flags),
        command: (more) => `${commandOf(input)} ${more}`,
      });
  if (!noResearch) {
    say(
      note === undefined
        ? "Chapter and topic titles may appear in web searches."
        : "Your note, goal and prior knowledge may appear in web searches.",
    );
  }

  const result = await withCliErrors(() =>
    runParentJob<Steps>(
      {
        op: reviseOp.name,
        opVersion: reviseOp.version,
        rigDir,
        logArgs: {
          ...(note === undefined ? {} : { note }),
          ...(edit === undefined ? {} : { deepen: edit.tracks }),
          ...(input.to === undefined ? {} : { to: input.to }),
          ...(noResearch ? { noResearch } : names),
        },
        ...(jobId === undefined ? {} : { jobId }),
        ...(origin === undefined ? {} : { origin }),
      },
      env,
      async (child) => {
        const failed = (step: JobResult) => ({
          status: step.status,
          value: { problems: [], failed: step },
        });
        if (raises) {
          const raised = await child(planEditOp, raiseTo(FIELD_SINCE.update), options);
          if (raised.status !== "succeeded") return failed(raised);
          say(RAISED);
        }
        if (note !== undefined) {
          const outline = await child(reviseOp, reviseArgs(names), options);
          say(formatJobSummary(outline).trimEnd());
          if (outline.status !== "succeeded") return failed(outline);
          const lines = outline.tasks.flatMap((task) => task.notes ?? []);
          if (lines.length > 0) say(["Notes:", ...lines.map((l) => `  ${plain(l)}`)].join("\n"));
        }
        if (edit !== undefined) {
          const planned = await child(planEditOp, { edits: [edit] }, options);
          if (planned.status !== "succeeded") return failed(planned);
        }
        const now = await loadRigAt(rigDir);
        if (noResearch || now === undefined || topicsToResearch(now, true).length === 0) {
          return { status: "succeeded", value: { problems: [] } };
        }
        const { problems, research } = await runResearchSteps({
          child,
          options,
          dir: rigDir,
          ref,
          args: {
            pending: true,
            ...(note === undefined ? {} : { note }),
            ...(names.keepPrivate === undefined ? {} : { keepPrivate: [...names.keepPrivate] }),
          },
          again: againCommand(ref, now),
          say,
        });
        return {
          status: problems.length === 0 ? "succeeded" : "failed",
          value: { problems, ...(research === undefined ? {} : { research }) },
        };
      },
    ),
  );

  const after = await loadRigAt(rigDir);
  const update = after === undefined ? null : courseUpdate(after);
  if (json) {
    io.stdout.write(`${JSON.stringify(jsonResult(result, rigDir, update), null, 2)}\n`);
  }
  const step = result.value?.failed;
  if (step !== undefined) {
    throw errorFor(
      step.exitCode,
      step.stop?.message ??
        step.tasks[0]?.error?.message ??
        "the changes could not be worked out; the rig is as it was",
    );
  }
  if (update !== null && after !== undefined) {
    say(formatUpdate(update, after, ref).trimEnd());
    say(
      [
        ...readyLines(ref),
        ...(result.jobs.some(({ commits }) => commits > 0)
          ? [`To undo every step of this, run \`rig revert ${result.jobId}\`.`]
          : []),
      ].join("\n"),
    );
  }
  if (result.status !== "succeeded") {
    const { problems = [], research } = result.value ?? {};
    const chapters = research === undefined ? [] : unsavedChapters(research);
    throw errorFor(
      1,
      problems.length > 0
        ? problems.join("\n")
        : `The job was stopped. What it finished is saved. To find the missing sources, run rig research ${ref} --pending${chapters.map((id) => ` --track ${id}`).join("")}`,
    );
  }
}
