import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  CURRICULUM_FILE,
  curriculumSchema,
  error,
  FrontMatterEditError,
  manifestSchema,
  type NewArgs,
  newArgsSchema,
  RESEARCH_FILE,
  type ResearchReference,
  RIG_MANIFEST_FILE,
  ROOT_FIELD,
  type SourcePolicy,
  setFrontMatterFields,
} from "@learn-rig/contract";
import { parse, stringify } from "yaml";
import { stagedFiles, stagedProposals } from "../designer/collect.js";
import { designerGates } from "../designer/gates.js";
import { parseDesignerNotes } from "../designer/notes.js";
import {
  imposeOwnedFields,
  normalizeProposedCurriculum,
  type OwnedFields,
  ownedFieldsForNew,
} from "../designer/owned-fields.js";
import { designerReference } from "../designer/reference.js";
import {
  GITIGNORE_TEXT,
  licenseText,
  ROOT_FILE_NAMES,
  readmeText,
} from "../designer/root-files.js";
import { checkProposedPages } from "../research/check-proposed.js";
import {
  parseDesignerResearch,
  RESEARCH_NOTES_FILE,
  researchFileText,
} from "../research/references.js";
import { START_PAGES_FILE, startPagesFiles } from "../sources/check-pages.js";
import type { AgentOpDefinition, OpContext, TaskOutput, TaskPlan, VerifyResult } from "./types.js";

/**
 * `new` (FEAT-005): the Designer. One agent task turns the interview into a proposed rig:
 * `rig.yaml` (the teaching parts; the runner sets its own fields, D1), a proposed
 * `curriculum.yaml`, kind proposals when needed and, for a rig that is its own repository, the
 * root files. Nothing is learner-facing yet, so no source is recorded.
 */

/** Files the runner stages for the agent, never collected back. */
export const INTERVIEW_FILE = "interview.json";
export const NOTES_FILE = "notes.json";

/** What `planTasks` fixes for every attempt of the job. */
interface NewTaskData {
  readonly owned: OwnedFields;
}

function ownedOf(task: TaskPlan): OwnedFields {
  return (task.data as NewTaskData).owned;
}

/** The interview as the agent sees it: answers, source ids and domains; no paths or commands. */
export function interviewFor(args: NewArgs, owned: OwnedFields): string {
  // A run with the open web never gets a private id, not even the names of the learner's sources.
  const reading = args.research
    ? {
        research: true,
        preferredSites: owned.sourcePolicy.web.domains,
        ...(args.avoid.length === 0 ? {} : { avoidSites: args.avoid }),
      }
    : { sources: owned.sourcePolicy };
  const interview = {
    id: args.id,
    topic: args.topic,
    ...(args.goal === undefined ? {} : { goal: args.goal }),
    ...(args.prior === undefined ? {} : { prior: args.prior }),
    ...(args.time === undefined ? {} : { time: args.time }),
    ...(owned.bridges.length === 0 ? {} : { bridges: owned.bridges }),
    license: owned.license,
    ...reading,
    ...(owned.startPages === undefined ? {} : { startPages: owned.startPages }),
  };
  return `${JSON.stringify(interview, null, 2)}\n`;
}

/** The staged `rig.yaml`: the runner-owned fields filled, the rest for the agent. */
export function manifestSkeleton(owned: OwnedFields): string {
  const learner = Object.keys(owned.learner).length === 0 ? undefined : owned.learner;
  const fields = {
    contract: owned.contract,
    uuid: owned.uuid,
    id: owned.id,
    license: owned.license,
    citations: owned.citations,
    ...(learner === undefined ? {} : { learner }),
    ...(owned.bridges.length === 0 ? {} : { bridges: owned.bridges }),
    sourcePolicy: owned.sourcePolicy,
    ...(owned.startPages === undefined ? {} : { startPages: owned.startPages }),
  };
  return [
    "# The fields below are set by the runner; keep them as they are.",
    "# Add: title, description, learner.persona, levels, mentor, boss, kinds, phases.",
    stringify(fields, { lineWidth: 0 }).trimEnd(),
    "",
  ].join("\n");
}

/** The root files a rig that is its own repository gets, when they do not exist yet. */
async function rootFiles(
  ctx: OpContext<NewArgs>,
  manifestText: string,
  curriculumText: string | undefined,
): Promise<Record<string, string>> {
  if (ctx.repo.rigPath !== "") {
    return {};
  }
  const out: Record<string, string> = {};
  const absent = async (name: string) =>
    !existsSync(join(ctx.rigDir, name)) && (await ctx.readHead(name)) === undefined;
  let manifest: ReturnType<typeof manifestSchema.safeParse> | undefined;
  let curriculum: ReturnType<typeof curriculumSchema.safeParse> | undefined;
  try {
    manifest = manifestSchema.safeParse(parse(manifestText));
    curriculum =
      curriculumText === undefined ? undefined : curriculumSchema.safeParse(parse(curriculumText));
  } catch {
    // Unparseable files fail the gates; the README waits for an attempt that passes.
  }
  for (const name of ROOT_FILE_NAMES) {
    if (!(await absent(name))) {
      continue;
    }
    if (name === "LICENSE") {
      out[name] = licenseText(ctx.args.license);
    } else if (name === ".gitignore") {
      out[name] = GITIGNORE_TEXT;
    } else if (manifest?.success === true && curriculum?.success === true) {
      out[name] = readmeText(manifest.data, curriculum.data);
    }
  }
  return out;
}

/** What the agent sees of the owned fields: an open run learns no id of a private source. */
function shownOwned(args: NewArgs, owned: OwnedFields): OwnedFields {
  return args.research
    ? { ...owned, sourcePolicy: { ...owned.sourcePolicy, mcp: [], local: [] } }
    : owned;
}

/** The agent's own files of an attempt, for the next one, and the references that passed. */
interface NewProposed {
  readonly files: Readonly<Record<string, string>>;
}
interface NewProgress extends NewProposed {
  readonly references: readonly ResearchReference[];
}

/** References an outline needs to rest on. */
const MIN_REFERENCES = 2;

/** What a job log keeps of the interview: never the learner's answers, sites or pages. */
export function newLogArgs(args: NewArgs): Record<string, unknown> {
  const { id, license, sources, research, dir } = args;
  return { id, license, sources: { local: sources.local, mcp: sources.mcp }, research, dir };
}

export const newOp: AgentOpDefinition<NewArgs> = {
  name: "new",
  version: "1.2.0",
  mode: "agent",
  argsSchema: newArgsSchema,
  logArgs: newLogArgs,
  // The agent opens the interview, and the log must not hold the answers.
  redactAgentContent: true,
  requiresApproved: false,
  createsRig: true,
  writesRootFiles: true,
  writesResearchFile: true,
  defaultBudgetUsd: 3,
  // Web search is granted only when the interview's policy allows it (the sandbox profile).
  capabilities: {
    files: { read: true, write: true },
    sources: true,
    webSearch: true,
    openWeb: false,
  },
  capabilitiesFor({ args }) {
    return args.research
      ? { ...newOp.capabilities, sources: false, webSearch: true, openWeb: true }
      : newOp.capabilities;
  },
  avoidedSites: ({ args }) => args.avoid,
  skill: "new",
  sourcePolicy(ctx): SourcePolicy {
    const { sources } = ctx.args;
    return {
      mcp: [...sources.mcp],
      local: [...sources.local],
      web: {
        domains: [...sources.web.domains],
        search: !ctx.args.research && sources.web.search,
      },
    };
  },
  async planTasks(ctx) {
    const data: NewTaskData = { owned: ownedFieldsForNew(ctx.args, ctx.newUuid()) };
    return [{ id: "design", scope: "rig", nodes: [], data }];
  },
  async stage(ctx, task, progress) {
    const { research } = ctx.args;
    const owned = shownOwned(ctx.args, ownedOf(task));
    const earlier = (progress as NewProgress | undefined)?.files;
    return {
      files: {
        [INTERVIEW_FILE]: interviewFor(ctx.args, owned),
        [RIG_MANIFEST_FILE]: manifestSkeleton(owned),
        ...startPagesFiles(owned.startPages),
        ...designerReference(),
        ...earlier,
      },
      ...(earlier === undefined
        ? {}
        : {
            retryNote:
              "This folder holds the files you wrote. Fix the problems and keep everything else as it is.",
          }),
      prompt: [
        `Design a new rig for the topic in ${INTERVIEW_FILE}, following your instructions.`,
        `Complete ${RIG_MANIFEST_FILE}, write ${CURRICULUM_FILE} and ${research ? RESEARCH_NOTES_FILE : NOTES_FILE}, and write`,
        "proposals/<id>.md only when no registered kind can carry an exercise the rig needs.",
        "The formats are in reference/format.md and the registered kinds in reference/kinds.md.",
        ...(owned.startPages === undefined
          ? []
          : [`Start reading at the pages in ${START_PAGES_FILE}.`]),
        ...(research
          ? ["Research is on: look at how others teach the subject before you write the outline."]
          : []),
      ].join("\n"),
    };
  },
  async collect(ctx, task, staging): Promise<TaskOutput> {
    const owned = ownedOf(task);
    const writes: Record<string, string> = {
      ...(await stagedFiles(staging, {
        skip: [
          RIG_MANIFEST_FILE,
          CURRICULUM_FILE,
          INTERVIEW_FILE,
          NOTES_FILE,
          START_PAGES_FILE,
          ...(ctx.args.research ? [RESEARCH_NOTES_FILE] : []),
        ],
        skipDirs: ["reference", "proposals"],
      })),
    };

    const manifestText = await staging.read(RIG_MANIFEST_FILE);
    let manifestOut: string | undefined;
    if (manifestText !== undefined) {
      const edit = imposeOwnedFields(manifestText, owned);
      if (edit.overwritten.length > 0) {
        ctx.logger.debug(
          { taskId: task.id, fields: edit.overwritten },
          "set the runner-owned fields over the agent's values",
        );
      }
      manifestOut = edit.text;
      writes[RIG_MANIFEST_FILE] = edit.text;
    }

    const curriculumText = await staging.read(CURRICULUM_FILE);
    let curriculumOut: string | undefined;
    if (curriculumText !== undefined) {
      const edit = normalizeProposedCurriculum(curriculumText);
      if (edit.overwritten.length > 0) {
        ctx.logger.debug(
          { taskId: task.id, fields: edit.overwritten },
          "normalized the proposed curriculum",
        );
      }
      curriculumOut = edit.text;
      writes[CURRICULUM_FILE] = edit.text;
    }

    const created = ctx.now().toISOString().slice(0, 10);
    const proposals = await stagedProposals(staging);
    for (const [path, text] of Object.entries(proposals)) {
      try {
        writes[path] = setFrontMatterFields(text, { created, status: "proposed" });
      } catch (cause) {
        if (!(cause instanceof FrontMatterEditError)) {
          throw cause;
        }
        // The proposals gate reports the missing front matter to the agent.
        writes[path] = text;
      }
    }

    if (manifestOut !== undefined) {
      Object.assign(writes, await rootFiles(ctx, manifestOut, curriculumOut));
    }

    if (ctx.args.research) {
      const files: Record<string, string> = { ...proposals };
      for (const [path, text] of [
        [RIG_MANIFEST_FILE, manifestText],
        [CURRICULUM_FILE, curriculumText],
        [RESEARCH_NOTES_FILE, await staging.read(RESEARCH_NOTES_FILE)],
      ] as const) {
        if (text !== undefined) {
          files[path] = text;
        }
      }
      const proposed: NewProposed = { files };
      return { writes, message: ctx.args.id, proposed };
    }
    const stray = writes[RESEARCH_FILE] !== undefined;

    const notes = parseDesignerNotes(await staging.read(NOTES_FILE));
    if (notes.warning !== undefined) {
      ctx.logger.warn({ taskId: task.id }, `ignored the Designer's notes: ${notes.warning}`);
    }
    return {
      writes,
      message: ctx.args.id,
      ...(notes.lines.length === 0 ? {} : { notes: notes.lines }),
      ...(stray
        ? {
            diagnostics: [
              error(
                "write.outside-scope",
                RESEARCH_FILE,
                ROOT_FIELD,
                "this task may not write this file",
              ),
            ],
          }
        : {}),
    };
  },
  /** With research: checks the references of the outline and writes `research.yaml`. */
  async verify(ctx, task, input): Promise<VerifyResult> {
    if (!ctx.args.research) {
      return { output: input.output };
    }
    const { files } = input.output.proposed as NewProposed;
    const notes = parseDesignerResearch(files[RESEARCH_NOTES_FILE]);
    const checked = await checkProposedPages({
      taskId: task.id,
      attempt: input.attempt,
      proposed: notes.references,
      opened: input.opened,
      avoid: input.avoid,
      openPage: input.openPage,
      clock: ctx.now,
      log: input.log,
    });
    const references = new Map(
      ((input.progress as NewProgress | undefined)?.references ?? []).map((reference) => [
        reference.url,
        reference,
      ]),
    );
    for (const { source } of checked.readable) {
      if (source.via.type === "web") {
        const { title, why, openedAt, published } = source;
        references.set(source.via.url, {
          url: source.via.url,
          title,
          why,
          openedAt,
          ...(published === undefined ? {} : { published }),
        });
      }
    }
    const reasons = [
      ...(notes.problem === undefined ? [] : [notes.problem]),
      ...checked.refused.map(
        ({ url, problem }) =>
          `${url.slice(0, 250)}: ${problem.message.slice(0, 250).replace(/\.$/, "")}`,
      ),
    ].slice(0, 6);
    const missing = MIN_REFERENCES - references.size;
    const progress: NewProgress = { files, references: [...references.values()] };
    const { proposed: _proposed, ...output } = input.output;
    return {
      output: {
        ...output,
        writes: {
          ...output.writes,
          [RESEARCH_FILE]: researchFileText({
            leftOut: notes.leftOut,
            references: progress.references,
            avoid: ctx.args.avoid,
            questions: notes.questions,
          }),
        },
      },
      soft:
        missing <= 0
          ? []
          : [
              error(
                "research.references.short",
                RESEARCH_FILE,
                "references",
                `the outline needs ${missing} more ${missing === 1 ? "reference" : "references"} you opened and read; add ${missing === 1 ? "it" : "them"} to ${RESEARCH_NOTES_FILE}.${reasons.map((reason) => ` ${reason}.`).join("")}`,
              ),
            ],
      progress,
    };
  },
  gates(_ctx, _task, rig) {
    return designerGates(rig);
  },
};
