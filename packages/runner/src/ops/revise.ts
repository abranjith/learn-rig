import {
  type Change,
  type ChangeSet,
  type ChapterDepth,
  CURRICULUM_FILE,
  type Curriculum,
  curriculumSchema,
  type Diagnostic,
  deriveParts,
  error,
  FIELD_SINCE,
  FrontMatterEditError,
  hasPrivateSources,
  lessonTopics,
  levelIndex,
  NODES_DIR,
  previewUpdate,
  RESEARCH_FILE,
  type ReviseArgs,
  RIG_MANIFEST_FILE,
  type Rig,
  ROOT_FIELD,
  rangeExcludesBefore,
  reviseArgsSchema,
  setFrontMatterFields,
  updateResearchScope,
  validateRig,
  withDerivedSites,
} from "@learn-rig/contract";
import { isMap, parse, parseDocument, stringify } from "yaml";
import { stagedFiles, stagedProposals } from "../designer/collect.js";
import { designerCurriculumGates, designerGates } from "../designer/gates.js";
import { parseDesignerNotes } from "../designer/notes.js";
import {
  buildOpenWebOutline,
  CHANGE_SET_FILE,
  mapHandles,
  OUTLINE_FILE,
  openWebProblems,
  withHandles,
} from "../designer/open-web.js";
import {
  imposeOwnedFields,
  normalizeProposedCurriculum,
  type OwnedFields,
  ownedFieldsFromHead,
  PLANNED_SINCE,
} from "../designer/owned-fields.js";
import { changeSetReference, designerReference } from "../designer/reference.js";
import { parseRenames, planFolders, RENAMES_FILE, type Renames } from "../designer/renames.js";
import {
  type DesignerResearch,
  parseDesignerResearch,
  RESEARCH_NOTES_FILE,
} from "../research/references.js";
import {
  type BlockedCourse,
  blockAdded,
  CURRENT_SOURCES_FILE,
  currentResearch,
  currentSources,
  parseRequests,
  REQUESTS_FILE,
  requestedTopics,
  revisedResearch,
} from "../research/revise.js";
import { NOTE_FILE } from "../research/stage.js";
import { siteRules } from "../research/target.js";
import { START_PAGES_FILE, startPagesFiles } from "../sources/check-pages.js";
import { readExact } from "./approve.js";
import { INTERVIEW_FILE, NOTES_FILE } from "./new.js";
import type {
  AgentOpDefinition,
  OpContext,
  TaskOutput,
  TaskPlan,
  VerifyInput,
  VerifyResult,
} from "./types.js";

/**
 * `revise` (FEAT-005): the Designer again, following the learner's note.
 *
 * - **proposed** topic list: the agent rewrites the teaching parts of `rig.yaml`, the curriculum
 *   and new proposals; the runner keeps every runner-owned field at its HEAD value. It also
 *   moves the folders of renamed topics and removes those of dropped ones (`renames.json`).
 *   By default this run has the open web and nothing private (FEAT-025): it sees no id, title or
 *   reason of a local or MCP source. It may change the research notes and names the topics that
 *   need other sources; `rig revise` then runs `research` for them.
 * - **approved** topic list: nothing learner-facing changes now. The agent writes a change set,
 *   which becomes the curriculum's `pendingChangeSet` (replacing any earlier one) and takes
 *   effect at `rig approve`. Gates check that it applies cleanly, so approval never fails. By
 *   default this run has the open web too (FEAT-030): it sees the course only through
 *   `designer/open-web.ts`, and learn-rig adds the parts, sources and sites itself.
 */

export type ReviseMode = "proposed" | "approved";

/** Staged files of `revise`. */
export { CHANGE_SET_FILE, NOTE_FILE };
export const PENDING_FILE = "pending-change-set.yaml";

interface ReviseTaskData {
  readonly mode: ReviseMode;
}

function modeOf(task: TaskPlan): ReviseMode {
  return (task.data as ReviseTaskData).mode;
}

/** True for a run with the open web, and so without private sources. */
export function revisesOpenly({
  args,
  head,
}: Pick<OpContext<ReviseArgs>, "args" | "head">): boolean {
  return args.noResearch !== true && head !== undefined;
}

const isApproved = (rig: Rig | undefined) => rig?.curriculum?.status === "approved";

/** What `planReport` holds for a run on a proposed plan with research. */
export interface ReviseReport {
  /** Topics whose sources the note wants changed, by their final ids. */
  readonly requested: readonly string[];
}
const reports = new WeakMap<object, ReviseReport>();

/** What an open run hands from `collect` to `verify`. */
interface OpenProposal {
  readonly blocked: BlockedCourse;
  /** Absent when the agent left the research notes out. */
  readonly research?: DesignerResearch;
  readonly requests: readonly string[];
}
interface Proposal {
  readonly renames: Renames;
  readonly open?: OpenProposal;
}

/** What an approved-mode run hands from `collect` to `verify`. */
interface UpdateProposal {
  readonly depths: readonly ChapterDepth[];
  readonly leftOut?: unknown;
}

/**
 * The learner's fields after an open run: a researched plan needs citations and planned sources.
 * A plan that already has lessons keeps its rule, which those lessons were written by.
 */
function ownedFor({ manifest, content }: Rig, open: boolean): OwnedFields {
  const owned = ownedFieldsFromHead(manifest);
  return open
    ? {
        ...owned,
        citations: [...content.values()].some(({ layers }) => layers.length > 0)
          ? owned.citations
          : "required",
        contract: rangeExcludesBefore(owned.contract, PLANNED_SINCE)
          ? owned.contract
          : `^${PLANNED_SINCE}`,
      }
    : owned;
}

/** `rig.yaml` as an open run sees it: without the ids of private sources. */
function shownManifest(head: Rig, text: string): string {
  const owned = ownedFor(head, true);
  const sourcePolicy = { ...owned.sourcePolicy, local: [], mcp: [] };
  return imposeOwnedFields(text, { ...owned, sourcePolicy }).text;
}

function headRig(ctx: OpContext<ReviseArgs>): Rig {
  if (ctx.head === undefined) {
    throw new Error("revise needs a committed rig");
  }
  return ctx.head;
}

/** The learner's earlier answers, read back from `learner` and `bridges`. */
function interviewFromHead(rig: Rig, open: boolean): string {
  const { learner, bridges, id, license } = rig.manifest;
  return `${JSON.stringify(
    {
      id,
      persona: learner.persona,
      ...(learner.goal === undefined ? {} : { goal: learner.goal }),
      ...(learner.prior === undefined ? {} : { prior: learner.prior }),
      ...(learner.time === undefined ? {} : { time: learner.time }),
      ...(bridges.length === 0 ? {} : { bridges }),
      license,
      ...(open
        ? { research: true, preferredSites: rig.manifest.sourcePolicy.web.domains }
        : { sources: rig.manifest.sourcePolicy }),
    },
    null,
    2,
  )}\n`;
}

function outside(path: string, mode: ReviseMode): Diagnostic {
  return error(
    "write.outside-scope",
    path,
    ROOT_FIELD,
    mode === "approved"
      ? `the topic list is approved: do not edit ${path}; describe the changes in ${CHANGE_SET_FILE} instead`
      : `do not write ${path}; revise rig.yaml, curriculum.yaml and proposals only`,
  );
}

/** The HEAD curriculum text with `pendingChangeSet` set (replacing any earlier set). */
export function withPendingChangeSet(
  text: string,
  changeSet: { readonly note: string; readonly changes: unknown; readonly [key: string]: unknown },
): string {
  const doc = parseDocument(text, { uniqueKeys: false });
  if (!isMap(doc.contents)) {
    return text;
  }
  doc.set("pendingChangeSet", doc.createNode(changeSet, { flow: false }));
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}

/**
 * The curriculum text with the agent's changes, for the id assignment. With depths alone there
 * is no valid set yet: `completeUpdate` writes one after it added the parts for them.
 */
async function draftUpdate(
  ctx: OpContext<ReviseArgs>,
  changes: readonly unknown[],
): Promise<Record<string, string>> {
  const text = (await ctx.readHead(CURRICULUM_FILE)) ?? "";
  if (changes.length > 0) {
    return { [CURRICULUM_FILE]: withPendingChangeSet(text, { note: ctx.args.note, changes }) };
  }
  const doc = parseDocument(text, { uniqueKeys: false });
  doc.delete("pendingChangeSet");
  return { [CURRICULUM_FILE]: doc.toString({ lineWidth: 0, flowCollectionPadding: false }) };
}

interface AgentChanges {
  readonly changes: readonly unknown[];
  readonly depths: readonly unknown[];
  readonly leftOut?: unknown;
}

/** Fields of the pending set that learn-rig fills in itself. */
const RUNNER_FIELDS = ["note", "sources", "sites"];

/** Reads `change-set.yaml`: what the agent may write in it, or a diagnostic for the agent. */
function readChanges(text: string | undefined): {
  read?: AgentChanges;
  problem?: Diagnostic;
} {
  const problem = (message: string) => ({
    problem: error("designer.changeSet.missing", CHANGE_SET_FILE, "changes", message),
  });
  if (text === undefined) {
    return problem(`write the changes to ${CHANGE_SET_FILE} as \`changes: [...]\``);
  }
  let value: unknown;
  try {
    value = parse(text);
  } catch (cause) {
    return problem(`${CHANGE_SET_FILE} is not valid YAML: ${(cause as Error).message}`);
  }
  const fields: Record<string, unknown> =
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : { changes: value };
  const extra = Object.keys(fields).find((key) => RUNNER_FIELDS.includes(key));
  if (extra !== undefined) {
    const message = `leave out \`${extra}\`: learn-rig writes it`;
    return { problem: error("designer.changeSet.field", CHANGE_SET_FILE, extra, message) };
  }
  const { changes = [], depths = [], leftOut } = fields;
  if (!Array.isArray(changes) || !Array.isArray(depths) || changes.length + depths.length === 0) {
    return problem(`${CHANGE_SET_FILE} must hold a non-empty \`changes\` or \`depths\` list`);
  }
  return { read: { changes, depths, ...(leftOut === undefined ? {} : { leftOut }) } };
}

/** Collects a proposed-mode revision (as `new`, with HEAD's owned fields and locked proposals). */
async function collectProposed(
  ctx: OpContext<ReviseArgs>,
  task: TaskPlan,
  staging: Parameters<AgentOpDefinition<ReviseArgs>["collect"]>[2],
): Promise<TaskOutput> {
  const head = headRig(ctx);
  const isOpen = revisesOpenly(ctx);
  const diagnostics: Diagnostic[] = [];
  const writes: Record<string, string> = {};
  const open = isOpen ? await collectOpen(ctx, head, staging) : undefined;
  diagnostics.push(...(open?.diagnostics ?? []));
  for (const [path] of Object.entries(
    await stagedFiles(staging, {
      skip: [
        RIG_MANIFEST_FILE,
        CURRICULUM_FILE,
        INTERVIEW_FILE,
        NOTES_FILE,
        NOTE_FILE,
        RENAMES_FILE,
        START_PAGES_FILE,
        ...(isOpen ? [RESEARCH_NOTES_FILE, REQUESTS_FILE, CURRENT_SOURCES_FILE] : []),
      ],
      skipDirs: ["reference", "proposals"],
    }),
  )) {
    diagnostics.push(outside(path, "proposed"));
  }

  const manifestText = await staging.read(RIG_MANIFEST_FILE);
  if (manifestText !== undefined) {
    const committed = (await ctx.readHead(RIG_MANIFEST_FILE)) ?? "";
    // A file the agent left alone keeps the learner's comments, also on what it didn't see.
    const untouched = isOpen && manifestText === shownManifest(head, committed);
    const edit = imposeOwnedFields(
      untouched ? (open?.proposal.blocked.writes[RIG_MANIFEST_FILE] ?? committed) : manifestText,
      ownedFor(open?.proposal.blocked.rig ?? head, isOpen),
    );
    if (edit.overwritten.length > 0) {
      ctx.logger.debug(
        { taskId: task.id, fields: edit.overwritten },
        "set the runner-owned fields over the agent's values",
      );
    }
    writes[RIG_MANIFEST_FILE] = edit.text;
  }
  const curriculumText = await staging.read(CURRICULUM_FILE);
  if (curriculumText !== undefined) {
    writes[CURRICULUM_FILE] = normalizeProposedCurriculum(curriculumText).text;
  }

  const created = ctx.now().toISOString().slice(0, 10);
  const atHead = new Map(head.proposals.map((proposal) => [proposal.file, proposal]));
  for (const [path, text] of Object.entries(await stagedProposals(staging))) {
    const existing = atHead.get(path);
    if (existing !== undefined && existing.meta?.status !== "proposed") {
      if (text !== (await ctx.readHead(path))) {
        diagnostics.push(
          error(
            "designer.proposal.locked",
            path,
            ROOT_FIELD,
            `this proposal is ${existing.meta?.status ?? "reviewed"}; leave it unchanged`,
          ),
        );
      }
      continue;
    }
    try {
      writes[path] = setFrontMatterFields(text, {
        ...(existing?.meta === undefined ? { created } : {}),
        status: "proposed",
      });
    } catch (cause) {
      if (!(cause instanceof FrontMatterEditError)) {
        throw cause;
      }
      writes[path] = text;
    }
  }

  const notes = parseDesignerNotes(await staging.read(NOTES_FILE));
  if (notes.warning !== undefined) {
    ctx.logger.warn({ taskId: task.id }, `ignored the Designer's notes: ${notes.warning}`);
  }
  const read = parseRenames(await staging.read(RENAMES_FILE));
  if (read.problem !== undefined) {
    diagnostics.push(read.problem);
  }
  return {
    writes,
    proposed: {
      renames: read.renames,
      ...(open === undefined ? {} : { open: open.proposal }),
    } satisfies Proposal,
    message: "proposed",
    ...(notes.lines.length === 0 ? {} : { notes: notes.lines }),
    ...(diagnostics.length === 0 ? {} : { diagnostics }),
  };
}

/** Reads what an open run says about sources and research notes. */
async function collectOpen(
  ctx: OpContext<ReviseArgs>,
  head: Rig,
  staging: Parameters<AgentOpDefinition<ReviseArgs>["collect"]>[2],
): Promise<{ proposal: OpenProposal; diagnostics: Diagnostic[] }> {
  const text = await staging.read(RESEARCH_NOTES_FILE);
  const research = text === undefined ? undefined : parseDesignerResearch(text);
  const requests = parseRequests(await staging.read(REQUESTS_FILE));
  const blocked = await blockAdded(head, research?.avoid, ctx.readHead);
  return {
    proposal: {
      blocked,
      requests: requests.topics,
      ...(research === undefined ? {} : { research }),
    },
    diagnostics: [
      ...(research?.problem === undefined
        ? []
        : [error("designer.research.invalid", RESEARCH_NOTES_FILE, ROOT_FIELD, research.problem)]),
      ...(requests.problem === undefined ? [] : [requests.problem]),
      ...blocked.diagnostics,
    ],
  };
}

/**
 * Moves and removes topic folders so that they match the new outline (proposed mode). After an
 * open run it also checks the requested topics and writes the research notes.
 */
async function followTopics(
  ctx: OpContext<ReviseArgs>,
  task: TaskPlan,
  input: VerifyInput,
): Promise<VerifyResult> {
  const { output, assignments } = input;
  const { renames, open } = output.proposed as Proposal;
  const curriculumText = output.writes[CURRICULUM_FILE] ?? (await ctx.readHead(CURRICULUM_FILE));
  if (curriculumText === undefined || ctx.headCommit === null) {
    return { output };
  }
  const head = headRig(ctx);
  const plan = planFolders({ head, curriculumText, renames, assignments });
  const requested = requestedTopics({
    topics: open?.requests ?? [],
    curriculumText,
    headTopics: new Set(head.curriculum?.tracks.flatMap(({ nodes }) => nodes.map((n) => n.id))),
    assignments,
  });
  const diagnostics = [...plan.diagnostics, ...requested.diagnostics];
  if (diagnostics.length > 0) {
    return { output, diagnostics };
  }
  // Topic files without the pages of a site the note asked to block.
  const cleaned = Object.entries(open?.blocked.writes ?? {}).filter(([path]) =>
    path.startsWith(`${NODES_DIR}/`),
  );
  const cleanedText = new Map(cleaned);
  const writes: Record<string, string | null> = {
    ...output.writes,
    ...Object.fromEntries(cleaned),
  };
  for (const path of plan.deletes) {
    writes[path] = null;
  }
  for (const { from, to } of plan.moves) {
    const text = cleanedText.get(from) ?? (await readExact(ctx.repo, ctx.headCommit, from));
    if (text === undefined) {
      throw new Error(`${from} is missing at HEAD`);
    }
    writes[from] = null;
    writes[to] = text;
  }
  const notes = [...(output.notes ?? []), ...plan.notes];
  if (open !== undefined) {
    const { research, blocked } = open;
    const avoid = blocked.rig.research?.avoid ?? [];
    const revised =
      research === undefined
        ? { notes: [] }
        : await revisedResearch({
            head,
            avoid,
            research,
            taskId: task.id,
            verify: input,
            clock: ctx.now,
          });
    if (revised.text !== undefined) {
      writes[RESEARCH_FILE] = revised.text;
    }
    notes.push(...blocked.notes, ...revised.notes);
    reports.set(ctx, { requested: requested.topics });
  }
  return {
    output: { ...output, writes, ...(notes.length === 0 ? {} : { notes }) },
    folders: [...plan.folders, ...cleaned.map(([path]) => path.split("/")[1] ?? "")],
  };
}

/** Collects an approved-mode revision: only a change set, stored as the pending set. */
async function collectApproved(
  ctx: OpContext<ReviseArgs>,
  task: TaskPlan,
  staging: Parameters<AgentOpDefinition<ReviseArgs>["collect"]>[2],
): Promise<TaskOutput> {
  if (revisesOpenly(ctx)) {
    return collectOpenUpdate(ctx, task, staging);
  }
  const diagnostics: Diagnostic[] = [];
  const writes: Record<string, string> = {};
  // Every staged file but the change set must come back as it was staged.
  const staged = await stagedFiles(staging, {
    skip: [CHANGE_SET_FILE, NOTES_FILE, NOTE_FILE, INTERVIEW_FILE, PENDING_FILE, START_PAGES_FILE],
    skipDirs: ["reference", "proposals"],
  });
  for (const [path, text] of Object.entries(staged)) {
    if (path !== RIG_MANIFEST_FILE && path !== CURRICULUM_FILE) {
      diagnostics.push(outside(path, "approved"));
    } else if (text !== (await ctx.readHead(path))) {
      diagnostics.push(outside(path, "approved"));
    }
  }
  // New kind proposals may be added; existing ones stay as they are.
  const created = ctx.now().toISOString().slice(0, 10);
  for (const [path, text] of Object.entries(await stagedProposals(staging))) {
    const headText = await ctx.readHead(path);
    if (headText !== undefined) {
      if (text !== headText) {
        diagnostics.push(
          error(
            "designer.proposal.locked",
            path,
            ROOT_FIELD,
            "existing proposals stay unchanged while the topic list is approved",
          ),
        );
      }
      continue;
    }
    try {
      writes[path] = setFrontMatterFields(text, { created, status: "proposed" });
    } catch (cause) {
      if (!(cause instanceof FrontMatterEditError)) {
        throw cause;
      }
      writes[path] = text;
    }
  }

  const { read, problem } = readChanges(await staging.read(CHANGE_SET_FILE));
  let proposed: UpdateProposal | undefined;
  if (read === undefined) {
    if (problem !== undefined) diagnostics.push(problem);
  } else {
    const part = read.changes.findIndex(
      (change) => (change as { type?: unknown } | null)?.type === "add-phase",
    );
    if (part !== -1) diagnostics.push(noParts(part));
    const mapped = readDepths(read.depths, headRig(ctx));
    diagnostics.push(...mapped.diagnostics);
    proposed = withLeftOut(mapped.depths, read.leftOut);
    Object.assign(writes, await draftUpdate(ctx, read.changes));
  }
  const notes = parseDesignerNotes(await staging.read(NOTES_FILE));
  if (notes.warning !== undefined) {
    ctx.logger.warn({ taskId: task.id }, `ignored the Designer's notes: ${notes.warning}`);
  }
  return {
    writes,
    ...(proposed === undefined ? {} : { proposed }),
    message: "change set",
    ...(notes.lines.length === 0 ? {} : { notes: notes.lines }),
    ...(diagnostics.length === 0 ? {} : { diagnostics }),
  };
}

const noParts = (index: number) =>
  error(
    "designer.changeSet.field",
    CHANGE_SET_FILE,
    `changes[${index}].type`,
    "leave out `add-phase`; name chapters to go deeper in under `depths`",
  );

const withLeftOut = (depths: readonly ChapterDepth[], leftOut: unknown): UpdateProposal => ({
  depths,
  ...(leftOut === undefined ? {} : { leftOut }),
});

/** `depths` of a run that knows the course's ids. New chapters may be named by the agent's id. */
function readDepths(depths: readonly unknown[], rig: Rig) {
  const out: ChapterDepth[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const [index, raw] of depths.entries()) {
    const { chapter, depth } = (raw ?? {}) as { chapter?: unknown; depth?: unknown };
    const level = levelIndex(String(depth));
    if (typeof chapter === "string" && level !== undefined && level < rig.manifest.levels.length) {
      out.push({ track: chapter, level: String(depth) });
    } else {
      const message = `give a \`chapter\` and a \`depth\` from L0 to L${rig.manifest.levels.length - 1}`;
      diagnostics.push(
        error("designer.changeSet.field", CHANGE_SET_FILE, `depths[${index}]`, message),
      );
    }
  }
  return { depths: out, diagnostics };
}

/** What an open run on an approved course is given. */
const openStaging = (ctx: OpContext<ReviseArgs>) =>
  buildOpenWebOutline({ rig: headRig(ctx), keepPrivate: ctx.args.keepPrivate });

function stageOpenUpdate(ctx: OpContext<ReviseArgs>) {
  const { outline, text } = openStaging(ctx);
  const pages = outline.startingPages;
  return {
    files: {
      [NOTE_FILE]: `${ctx.args.note}\n`,
      [OUTLINE_FILE]: text,
      ...startPagesFiles(pages),
      ...changeSetReference(),
    },
    prompt: [
      "Mode: approved, with research. The course exists: change it only through a change set.",
      `Write ${CHANGE_SET_FILE} with the changes that follow the learner's note in ${NOTE_FILE}.`,
      `${OUTLINE_FILE} describes the course. Name its chapters and topics by their short ids, such as c1 and t1.`,
      outline.waiting === undefined
        ? "There is no earlier change set."
        : `Your set replaces the changes under \`waiting\` in ${OUTLINE_FILE}; carry over what still applies.`,
      "You can search the web and open any public page.",
      "The formats and rules are in reference/format.md.",
      ...(pages.length > 0 ? [`Start reading at the pages in ${START_PAGES_FILE}.`] : []),
    ].join("\n"),
  };
}

/** Collects an open run's changes, which name the course's own topics by handle. */
async function collectOpenUpdate(
  ctx: OpContext<ReviseArgs>,
  task: TaskPlan,
  staging: Parameters<AgentOpDefinition<ReviseArgs>["collect"]>[2],
): Promise<TaskOutput> {
  const head = headRig(ctx);
  const { table, text } = openStaging(ctx);
  const diagnostics: Diagnostic[] = [];
  const staged = await stagedFiles(staging, {
    skip: [CHANGE_SET_FILE, NOTES_FILE, NOTE_FILE, START_PAGES_FILE],
    skipDirs: ["reference"],
  });
  for (const [path, content] of Object.entries(staged)) {
    if (path !== OUTLINE_FILE || content !== text) {
      const message = `do not write ${path}; describe the changes in ${CHANGE_SET_FILE} instead`;
      diagnostics.push(error("write.outside-scope", path, ROOT_FIELD, message));
    }
  }
  const { read, problem } = readChanges(await staging.read(CHANGE_SET_FILE));
  const notes = parseDesignerNotes(await staging.read(NOTES_FILE));
  if (notes.warning !== undefined) {
    ctx.logger.warn({ taskId: task.id }, `ignored the Designer's notes: ${notes.warning}`);
  }
  const mapped = read === undefined ? undefined : mapHandles(read, table, head);
  if (problem !== undefined) diagnostics.push(problem);
  diagnostics.push(...(mapped?.diagnostics ?? []));
  return {
    writes:
      mapped === undefined || diagnostics.length > 0
        ? {}
        : await draftUpdate(ctx, [...mapped.changes, ...freedRequires(head, mapped.changes)]),
    ...(mapped === undefined ? {} : { proposed: withLeftOut(mapped.depths, read?.leftOut) }),
    message: "change set",
    ...(notes.lines.length === 0 ? {} : { notes: notes.lines }),
    ...(diagnostics.length === 0 ? {} : { diagnostics }),
  };
}

/**
 * Takes removed topics out of the prerequisites of the topics that stay. An open run may not see
 * the prerequisites, so it can't do this itself.
 */
function freedRequires(head: Rig, changes: readonly Change[]): Change[] {
  if (head.curriculum === undefined || !changes.some(({ type }) => type === "retire")) return [];
  const set: ChangeSet = { note: "-", changes: [...changes] };
  const { after, result } = previewUpdate({
    ...head,
    curriculum: { ...head.curriculum, pendingChangeSet: set },
  });
  if (result.diagnostics.length > 0 || after.curriculum === undefined) return [];
  const gone = retiredTopics(after.curriculum);
  for (const id of retiredTopics(head.curriculum)) gone.delete(id);
  return after.curriculum.tracks.flatMap((track) =>
    track.nodes.flatMap(({ id, retired, requires }) =>
      track.retired || retired || !requires.some((other) => gone.has(other))
        ? []
        : [
            {
              type: "requires" as const,
              id,
              requires: requires.filter((other) => !gone.has(other)),
            },
          ],
    ),
  );
}

/**
 * Completes a change set after its new topics have their ids: the parts that write its lessons,
 * the sources an earlier search found for topics that are still in it, and the sites those need.
 */
async function completeUpdate(
  ctx: OpContext<ReviseArgs>,
  { output, assignments }: VerifyInput,
): Promise<VerifyResult> {
  const text = output.writes[CURRICULUM_FILE];
  const proposal = output.proposed as UpdateProposal | undefined;
  const head = headRig(ctx);
  if (typeof text !== "string" || proposal === undefined) {
    return { output };
  }
  const curriculum = curriculumSchema.safeParse(parse(text));
  // The loader reports what is wrong with the changes.
  if (!curriculum.success) {
    return { output };
  }
  const { note } = ctx.args;
  const changes = curriculum.data.pendingChangeSet?.changes ?? [];
  const at = (set: ChangeSet): Rig => ({
    ...head,
    curriculum: { ...curriculum.data, pendingChangeSet: set },
  });
  const outline = previewUpdate(at({ note, changes }));
  const after = outline.after.curriculum;
  const open = revisesOpenly(ctx);
  const set: ChangeSet = { note, changes };
  if (outline.result.diagnostics.length === 0 && after !== undefined) {
    const known = new Set(after.tracks.map(({ id }) => id));
    const assigned = new Map(
      assignments
        .filter(({ namespace }) => namespace === "track")
        .map((entry) => [entry.suggested, entry.assigned]),
    );
    const depths = proposal.depths.map(({ track, level }) => ({
      track: assigned.get(track) ?? track,
      level,
    }));
    const missing = depths.findIndex(({ track }) => !known.has(track));
    if (missing !== -1) {
      const message = `\`${depths[missing]?.track}\` is not a chapter of the course`;
      const field = `depths[${missing}].chapter`;
      return {
        output,
        diagnostics: [error("designer.handle.unknown", CHANGE_SET_FILE, field, message)],
      };
    }
    set.changes = [
      ...changes,
      ...deriveParts(head, after, depths).map((phase) => ({ type: "add-phase" as const, phase })),
    ];
  }
  if (set.changes.length === 0) {
    const message = "every chapter you named already has these lessons; propose a change";
    return {
      output,
      diagnostics: [error("designer.changeSet.missing", CHANGE_SET_FILE, "depths", message)],
    };
  }
  if (proposal.leftOut !== undefined) set.leftOut = proposal.leftOut as ChangeSet["leftOut"];
  if (open) {
    const topics = new Set(
      updateResearchScope(at(set)).flatMap(({ nodes }) => nodes.map(({ id }) => id)),
    );
    const kept = (head.curriculum?.pendingChangeSet?.sources ?? []).filter(({ node }) =>
      topics.has(node),
    );
    const order = lessonTopics(after).map(({ node }) => node.id);
    const { sources, sites } = withDerivedSites(kept, order, siteRules(head));
    // Present even when empty: approval then knows that sources are still being looked for.
    set.sources = sources;
    if (sites.length > 0) set.sites = sites;
  }
  return {
    output: {
      ...output,
      writes: {
        ...output.writes,
        [CURRICULUM_FILE]: withPendingChangeSet(
          (await ctx.readHead(CURRICULUM_FILE)) ?? "",
          // Without shared objects, so that the file has no YAML aliases.
          JSON.parse(JSON.stringify(set)) as ChangeSet,
        ),
      },
    },
  };
}

/**
 * The approved-mode gates (`designer.changeSet.*`): the pending set applies without problems,
 * and the rig it produces passes the contract gates against HEAD and the curriculum rules.
 */
export function changeSetGates(rig: Rig, head: Rig | undefined): Diagnostic[] {
  const pending = rig.curriculum?.pendingChangeSet;
  if (rig.curriculum === undefined || pending === undefined) {
    return [];
  }
  // The gates see the parsed course; its YAML form is equivalent for applying the set.
  const { after, result } = previewUpdate(rig);
  if (result.diagnostics.length > 0) {
    return result.diagnostics.map((d) =>
      error(
        "designer.changeSet.apply",
        CURRICULUM_FILE,
        d.field,
        `the change set does not apply: ${d.message}`,
        d.line,
      ),
    );
  }
  const problems = [
    ...validateRig(after, head === undefined ? {} : { previous: head }),
    ...designerCurriculumGates(after),
  ].filter((d) => d.severity === "error");
  return [
    ...problems.map((d) => ({ ...d, message: `after the change set is applied: ${d.message}` })),
    ...(after.curriculum === undefined ? [] : strandedRequires(rig.curriculum, after.curriculum)),
  ];
}

/**
 * Active nodes that require a node the change set retires: an error here (the contract only
 * warns about a retired prerequisite), so the set includes the `requires` changes it needs.
 */
function strandedRequires(before: Curriculum, after: Curriculum): Diagnostic[] {
  const retiredBefore = retiredTopics(before);
  const retiredAfter = retiredTopics(after);
  const out: Diagnostic[] = [];
  for (const track of after.tracks) {
    for (const node of track.nodes) {
      if (node.retired || track.retired) {
        continue;
      }
      for (const required of node.requires) {
        if (retiredAfter.has(required) && !retiredBefore.has(required)) {
          out.push(
            error(
              "node.requires.retired",
              CURRICULUM_FILE,
              "pendingChangeSet.changes",
              `after the change set is applied, \`${node.id}\` requires \`${required}\`, which the set retires; add a \`requires\` change for \`${node.id}\``,
            ),
          );
        }
      }
    }
  }
  return out;
}

const retiredTopics = ({ tracks }: Curriculum) =>
  new Set(
    tracks.flatMap((track) =>
      track.nodes.filter((node) => node.retired || track.retired).map((node) => node.id),
    ),
  );

export const reviseOp: AgentOpDefinition<ReviseArgs> = {
  name: "revise",
  version: "1.4.0",
  mode: "agent",
  argsSchema: reviseArgsSchema,
  requiresApproved: false,
  defaultBudgetUsd: 3,
  capabilities: {
    files: { read: true, write: true },
    sources: true,
    webSearch: true,
    openWeb: false,
  },
  redactAgentContent: true,
  logArgs({ note: _note, ...args }) {
    return args;
  },
  capabilitiesFor(ctx) {
    return revisesOpenly(ctx)
      ? { ...reviseOp.capabilities, sources: false, openWeb: true }
      : reviseOp.capabilities;
  },
  checkArgs({ noResearch }, rig) {
    if (rig && !isApproved(rig) && !noResearch && hasPrivateSources(rig))
      return [
        "Use --no-research for a draft with private sources, then run rig research separately.",
      ];
    return isApproved(rig) &&
      noResearch !== true &&
      rig !== undefined &&
      !rangeExcludesBefore(rig.manifest.contract, FIELD_SINCE.update)
      ? [
          `planned changes need the contract range \`^${FIELD_SINCE.update}\`; run \`rig revise\`, which raises it first`,
        ]
      : [];
  },
  async checkRepo({ args, rig }) {
    return rig !== undefined && isApproved(rig) && revisesOpenly({ args, head: rig })
      ? openWebProblems(rig, { for: "outline" }, args)
      : [];
  },
  agentDiagnostics(ctx, task, diagnostics) {
    return modeOf(task) === "approved" && revisesOpenly(ctx)
      ? withHandles(diagnostics, openStaging(ctx).table)
      : diagnostics;
  },
  writesResearchFile: true,
  planReport: (ctx) => reports.get(ctx),
  skill: "revise",
  async planTasks(ctx) {
    const mode: ReviseMode =
      headRig(ctx).curriculum?.status === "approved" ? "approved" : "proposed";
    const data: ReviseTaskData = { mode };
    return [{ id: "revise", scope: "curriculum", nodes: [], data }];
  },
  async stage(ctx, task) {
    const mode = modeOf(task);
    const head = headRig(ctx);
    const open = revisesOpenly(ctx);
    if (mode === "approved" && open) {
      return stageOpenUpdate(ctx);
    }
    const files: Record<string, string> = {
      [NOTE_FILE]: `${ctx.args.note}\n`,
      [INTERVIEW_FILE]: interviewFromHead(head, open),
      ...(open
        ? {
            [RESEARCH_NOTES_FILE]: currentResearch(head),
            [CURRENT_SOURCES_FILE]: currentSources(head),
            ...startPagesFiles(head.manifest.startPages),
          }
        : {}),
      ...designerReference(),
    };
    for (const path of [RIG_MANIFEST_FILE, CURRICULUM_FILE]) {
      const text = await ctx.readHead(path);
      if (text !== undefined) {
        files[path] = open && path === RIG_MANIFEST_FILE ? shownManifest(head, text) : text;
      }
    }
    for (const proposal of head.proposals) {
      const text = await ctx.readHead(proposal.file);
      if (text !== undefined) {
        files[proposal.file] = text;
      }
    }
    const pending = head.curriculum?.pendingChangeSet;
    if (mode === "approved" && pending !== undefined) {
      files[PENDING_FILE] = stringify(pending, { lineWidth: 0 });
    }
    const prompt =
      mode === "proposed"
        ? [
            "Mode: proposed. The topic list is not approved yet.",
            `Revise rig.yaml, curriculum.yaml and the proposals to follow the learner's note in ${NOTE_FILE}.`,
            "Keep everything the note does not ask to change.",
            ...(open
              ? [
                  "Research is on: you can search the web and open any public page. Follow the part of your instructions about research.",
                  `Write ${REQUESTS_FILE} when the note asks for other sources for a topic.`,
                ]
              : []),
          ]
        : [
            "Mode: approved. The topic list is approved: do not edit curriculum.yaml or rig.yaml.",
            `Write ${CHANGE_SET_FILE} with the changes that follow the learner's note in ${NOTE_FILE}.`,
            pending === undefined
              ? "There is no earlier change set."
              : `Your set replaces the earlier pending set in ${PENDING_FILE}; carry over what still applies.`,
          ];
    return {
      files,
      prompt: [
        ...prompt,
        "The formats and rules are in reference/format.md.",
        ...(open && (head.manifest.startPages?.length ?? 0) > 0
          ? [`Start reading at the pages in ${START_PAGES_FILE}.`]
          : []),
      ].join("\n"),
    };
  },
  async collect(ctx, task, staging) {
    return modeOf(task) === "approved"
      ? collectApproved(ctx, task, staging)
      : collectProposed(ctx, task, staging);
  },
  async verify(ctx, task, input) {
    return modeOf(task) === "proposed"
      ? followTopics(ctx, task, input)
      : completeUpdate(ctx, input);
  },
  gates(ctx, task, rig) {
    return modeOf(task) === "approved" ? changeSetGates(rig, ctx.head) : designerGates(rig);
  },
};
