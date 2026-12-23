import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  CURRICULUM_FILE,
  curriculumSchema,
  FrontMatterEditError,
  manifestSchema,
  type NewArgs,
  newArgsSchema,
  RIG_MANIFEST_FILE,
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
import { START_PAGES_FILE, startPagesFiles } from "../sources/check-pages.js";
import type { AgentOpDefinition, OpContext, TaskOutput, TaskPlan } from "./types.js";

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
  const interview = {
    id: args.id,
    topic: args.topic,
    ...(args.goal === undefined ? {} : { goal: args.goal }),
    ...(args.prior === undefined ? {} : { prior: args.prior }),
    ...(args.time === undefined ? {} : { time: args.time }),
    ...(owned.bridges.length === 0 ? {} : { bridges: owned.bridges }),
    license: owned.license,
    sources: owned.sourcePolicy,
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

export const newOp: AgentOpDefinition<NewArgs> = {
  name: "new",
  version: "1.1.0",
  mode: "agent",
  argsSchema: newArgsSchema,
  requiresApproved: false,
  createsRig: true,
  writesRootFiles: true,
  defaultBudgetUsd: 3,
  // Web search is granted only when the interview's policy allows it (the sandbox profile).
  capabilities: {
    files: { read: true, write: true },
    sources: true,
    webSearch: true,
    openWeb: false,
  },
  skill: "new",
  sourcePolicy(ctx): SourcePolicy {
    const { sources } = ctx.args;
    return {
      mcp: [...sources.mcp],
      local: [...sources.local],
      web: { domains: [...sources.web.domains], search: sources.web.search },
    };
  },
  async planTasks(ctx) {
    const data: NewTaskData = { owned: ownedFieldsForNew(ctx.args, ctx.newUuid()) };
    return [{ id: "design", scope: "rig", nodes: [], data }];
  },
  async stage(ctx, task) {
    const owned = ownedOf(task);
    return {
      files: {
        [INTERVIEW_FILE]: interviewFor(ctx.args, owned),
        [RIG_MANIFEST_FILE]: manifestSkeleton(owned),
        ...startPagesFiles(owned.startPages),
        ...designerReference(),
      },
      prompt: [
        `Design a new rig for the topic in ${INTERVIEW_FILE}, following your instructions.`,
        `Complete ${RIG_MANIFEST_FILE}, write ${CURRICULUM_FILE} and ${NOTES_FILE}, and write`,
        "proposals/<id>.md only when no registered kind can carry an exercise the rig needs.",
        "The formats are in reference/format.md and the registered kinds in reference/kinds.md.",
        ...(owned.startPages === undefined
          ? []
          : [`Start reading at the pages in ${START_PAGES_FILE}.`]),
      ].join("\n"),
    };
  },
  async collect(ctx, task, staging): Promise<TaskOutput> {
    const owned = ownedOf(task);
    const writes: Record<string, string> = {
      ...(await stagedFiles(staging, {
        skip: [RIG_MANIFEST_FILE, CURRICULUM_FILE, INTERVIEW_FILE, NOTES_FILE, START_PAGES_FILE],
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
    for (const [path, text] of Object.entries(await stagedProposals(staging))) {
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

    const notes = parseDesignerNotes(await staging.read(NOTES_FILE));
    if (notes.warning !== undefined) {
      ctx.logger.warn({ taskId: task.id }, `ignored the Designer's notes: ${notes.warning}`);
    }
    return {
      writes,
      message: ctx.args.id,
      ...(notes.lines.length === 0 ? {} : { notes: notes.lines }),
    };
  },
  gates(_ctx, _task, rig) {
    return designerGates(rig);
  },
};
