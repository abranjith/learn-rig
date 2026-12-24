import {
  type Diagnostic,
  error,
  MAX_PLANNED_SOURCES,
  type PlannedSource,
  type Rig,
  type SourceVia,
  sourceViaSchema,
  type Track,
  viaKey,
} from "@learn-rig/contract";
import { z } from "zod";
import type { LocalFolder, OpContext, TaskPlan, VerifyInput, VerifyResult } from "../ops/types.js";
import { pageText } from "../sources/page-tool.js";
import { normalizeVia, readMatches, readVia } from "../sources/record.js";
import { withPlannedIds } from "../sources/sources-file.js";
import type { ReadProblemCode } from "../sources/types.js";
import { plainLine } from "./check-proposed.js";
import { PLANNED_DIR, TOPICS_FILE } from "./stage.js";
import type { ResearchTarget, TopicSources } from "./target.js";

/**
 * The notes pass of `research` (FEAT-024): matches the learner's own folders and servers to the
 * topics of one chapter. It runs without any web access, so nothing in the notes can reach a web
 * search or a page. learn-rig reads every proposed note again itself.
 */

/** The learner's own sources one topic keeps. */
export const MAX_TOPIC_NOTES = 4;
/** What the agent may read, by source id. */
export const NOTE_SOURCES_FILE = "sources.json";

const MAX_PROPOSED = 20;
const MAX_TITLE_CHARS = 200;
const MAX_WHY_CHARS = 300;
const MAX_REASONS = 6;

const proposedNotesSchema = z
  .array(
    z.looseObject({
      source: z.string().default(""),
      path: z.string().nullish(),
      tool: z.string().nullish(),
      args: z.record(z.string(), z.unknown()).nullish(),
      url: z.unknown().optional(),
      title: z.string().default(""),
      why: z.string().default(""),
    }),
  )
  .max(MAX_PROPOSED);
type ProposedNote = z.infer<typeof proposedNotesSchema>[number];

/** A proposal that was refused in this job. */
interface TriedNote {
  readonly note: string;
  readonly reason: string;
}

interface TopicNotes {
  /** Sources the course has already, which this run does not store. */
  readonly course: readonly PlannedSource[];
  /** Every stored source that stays, web pages included. */
  readonly base: readonly PlannedSource[];
  /** Notes that make way once something new was found. */
  readonly replaced: readonly PlannedSource[];
  readonly found: readonly Omit<PlannedSource, "id">[];
  readonly tried: readonly TriedNote[];
  /** The agent answered without a problem, "nothing fits" included. */
  readonly done: boolean;
}
type Progress = ReadonlyMap<string, Pick<TopicNotes, "found" | "tried" | "done">>;

const isNote = ({ via }: Pick<PlannedSource, "via">) => via.type !== "web";

/** True when the course names a folder or a server of the learner's own. */
export function hasOwnSources(rig: Rig): boolean {
  const { local, mcp } = rig.manifest.sourcePolicy;
  return local.length + mcp.length > 0;
}

/** True when the topic can still take a note, or is to be done again. */
export function takesNotes({ stored, course }: TopicSources, redo: boolean): boolean {
  return redo || [...course, ...stored].filter(isNote).length < MAX_TOPIC_NOTES;
}

function notesOf(
  target: ResearchTarget,
  topic: string,
  redo: boolean,
  progress: unknown,
): TopicNotes {
  const { stored, course } = target.sourcesOf(topic);
  const isReplaced = (source: PlannedSource) => redo && isNote(source);
  return {
    course,
    base: stored.filter((source) => !isReplaced(source)),
    replaced: stored.filter(isReplaced),
    ...((progress as Progress | undefined)?.get(topic) ?? { found: [], tried: [], done: false }),
  };
}

const roomIn = ({ course, base, found }: TopicNotes) =>
  Math.min(
    MAX_TOPIC_NOTES - [...course, ...base].filter(isNote).length - found.length,
    MAX_PLANNED_SOURCES - course.length - base.length - found.length,
  );
const isOpen = (topic: TopicNotes) => !topic.done && roomIn(topic) > 0;

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Where a note is, in the form the agent writes it. */
function locate(via: SourceVia) {
  return via.type === "local"
    ? { source: via.source, path: via.path }
    : via.type === "mcp"
      ? { source: via.source, tool: via.tool, args: via.args }
      : {};
}

/** What the agent of a notes run gets. */
export function stageNotes(
  target: ResearchTarget,
  track: Track,
  task: TaskPlan,
  redo: boolean,
  progress: unknown,
  folders: readonly LocalFolder[],
) {
  const nodes = new Map(track.nodes.map((node) => [node.id, node]));
  const topics = task.nodes.flatMap((id) => {
    const notes = notesOf(target, id, redo, progress);
    if (!isOpen(notes)) {
      return [];
    }
    const node = nodes.get(id);
    return [
      {
        id,
        title: node?.title ?? id,
        ...(node?.summary === undefined ? {} : { summary: node.summary }),
        alreadyHas: [...[...notes.course, ...notes.base].filter(isNote), ...notes.found].map(
          ({ via, title }) => ({ ...locate(via), title }),
        ),
        alreadyTried: notes.tried,
      },
    ];
  });
  return {
    files: {
      [TOPICS_FILE]: json({ chapter: { title: track.title }, topics }),
      [NOTE_SOURCES_FILE]: json({
        folders: folders.map(({ id, root }) => ({ source: id, folder: root })),
        servers: target.rig.manifest.sourcePolicy.mcp.map((id) => ({ source: id })),
      }),
    },
    prompt: [
      "Mode: notes. Follow the part of your instructions about the learner's own notes.",
      `Match the notes in ${NOTE_SOURCES_FILE} to the topics in ${TOPICS_FILE}.`,
      `Write ${PLANNED_DIR}/<topic id>.json for each topic.`,
    ].join("\n"),
  };
}

/** Reader messages can quote a server's answer, so the log and the agent get these instead. */
const READ_PROBLEMS: Partial<Record<ReadProblemCode, string>> = {
  not_found: "learn-rig can't find it",
  outside_root: "it is outside the folder; give a path inside it",
  not_a_file: "it isn't a file",
  too_large: "it is too large",
  not_text: "it holds no text",
  not_utf8: "it isn't a text file",
  not_read_only: "the tool isn't known to only read",
};

interface CheckedNote {
  readonly note: string;
  readonly problem?: { readonly code: string; readonly message: string };
  readonly source?: Omit<PlannedSource, "id">;
}

const TYPES: Readonly<Record<string, string>> = {
  md: "text/markdown",
  markdown: "text/markdown",
  html: "text/html",
  htm: "text/html",
  csv: "text/csv",
  json: "application/json",
  yaml: "application/yaml",
  yml: "application/yaml",
  xml: "application/xml",
};
const mediaTypeOf = (path: string) =>
  TYPES[/\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? ""] ?? "text/plain";

function viaOf(proposed: ProposedNote): SourceVia | undefined {
  const { source, path, tool, args } = proposed;
  if ((path == null) === (tool == null)) {
    return undefined;
  }
  const parsed = sourceViaSchema.safeParse(
    path == null
      ? { type: "mcp", source, tool, args: args ?? {} }
      : { type: "local", source, path },
  );
  return parsed.success ? normalizeVia(parsed.data) : undefined;
}

async function checkNote(
  rig: Rig,
  topic: string,
  proposed: ProposedNote,
  task: TaskPlan,
  input: VerifyInput,
  now: () => Date,
): Promise<CheckedNote> {
  const note = plainLine(`${proposed.source} ${proposed.path ?? proposed.tool ?? ""}`, 200);
  if (proposed.url !== undefined) {
    return {
      note,
      problem: { code: "not_allowed", message: "web pages can't be added in this step" },
    };
  }
  const via = viaOf(proposed);
  if (via === undefined) {
    const message = "give its `source` with a `path`, or with a `tool` and its `args`";
    return { note, problem: { code: "invalid", message } };
  }
  const { local, mcp } = rig.manifest.sourcePolicy;
  const refuse = (code: string, message: string): CheckedNote => {
    log({ result: "refused", problem: { code, message } });
    return { note, problem: { code, message } };
  };
  type Outcome = Pick<Parameters<VerifyInput["log"]>[0], "result" | "chars" | "problem">;
  const log = (outcome: Outcome) =>
    input.log({
      type: "page_checked",
      taskId: task.id,
      attempt: input.attempt,
      topic,
      // Arguments may quote the notes, so they stay out of the log.
      via: via.type === "mcp" ? { ...via, args: {} } : via,
      hosts: [],
      ...outcome,
    });

  if (via.type === "web" || !(via.type === "local" ? local : mcp).includes(via.source)) {
    return refuse("not_allowed", `its \`source\` isn't one of those in ${NOTE_SOURCES_FILE}`);
  }
  if (
    via.type === "local" &&
    (/^([/\\]|[A-Za-z]:)/.test(via.path) || /^\.\.(\/|$)/.test(via.path))
  ) {
    return refuse("outside_root", READ_PROBLEMS.outside_root as string);
  }
  if (!input.observed.some((read) => readMatches(via, read))) {
    return refuse("not_opened", "you proposed it without reading it");
  }
  const at = now();
  const read = await readVia(via, input.readers);
  if ("problem" in read) {
    const { code } = read.problem;
    return refuse(code, READ_PROBLEMS[code] ?? "learn-rig can't read it");
  }
  const text = pageText(read.text);
  if (text === "") {
    return refuse("not_text", READ_PROBLEMS.not_text as string);
  }
  log({ result: "readable", chars: text.length });
  const name = via.type === "local" ? (via.path.split("/").at(-1) ?? via.path) : via.tool;
  const title =
    plainLine(proposed.title, MAX_TITLE_CHARS) || plainLine(name, MAX_TITLE_CHARS) || via.source;
  return {
    note,
    source: {
      via,
      title,
      mediaType: via.type === "local" ? mediaTypeOf(via.path) : "text/plain",
      why: plainLine(proposed.why, MAX_WHY_CHARS) || title,
      openedAt: at.toISOString(),
      chars: text.length,
    },
  };
}

/** Reads one topic's file; an empty list means that nothing fits. */
function readTopicFile(text: string | undefined): ProposedNote[] | string {
  if (text === undefined) {
    return "the file is missing; write [] when nothing fits";
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return "the file is not valid JSON";
  }
  const parsed = proposedNotesSchema.safeParse(raw);
  return parsed.success ? parsed.data : "the file has the wrong format";
}

function invalidNotes(
  topic: string,
  reasons: readonly TriedNote[],
  target: ResearchTarget,
): Diagnostic {
  const { file, field } = target.fileOf(topic);
  const why = reasons.slice(0, MAX_REASONS).map(({ note, reason }) => ` ${note}: ${reason}.`);
  return error(
    "research.notes.invalid",
    file,
    field,
    `some notes for the topic \`${topic}\` can't be used.${why.join("")}`,
  );
}

/** The topic's list to store, or undefined when nothing new was found. */
function listWith(topic: TopicNotes): PlannedSource[] | undefined {
  const old = new Set(topic.replaced.map(({ via }) => viaKey(via)));
  if (!topic.found.some(({ via }) => !old.has(viaKey(via)))) {
    return undefined;
  }
  return [...topic.base, ...withPlannedIds(topic.base, topic.found)];
}

/** Checks the agent's files, and turns the notes that can be read into planned sources. */
export async function verifyNotes(
  ctx: OpContext<{ readonly redo: boolean }>,
  target: ResearchTarget,
  task: TaskPlan,
  input: VerifyInput,
): Promise<VerifyResult> {
  const files = input.output.proposed as Readonly<Record<string, string>>;
  const progress = new Map<string, Pick<TopicNotes, "found" | "tried" | "done">>();
  const lists = new Map<string, readonly PlannedSource[]>();
  const soft: Diagnostic[] = [];
  // Nothing fits is an answer; no answer is not.
  let unanswered = false;
  for (const id of task.nodes) {
    let topic = notesOf(target, id, ctx.args.redo, input.progress);
    if (isOpen(topic)) {
      const file = `${PLANNED_DIR}/${id}.json`;
      const proposed = readTopicFile(files[file]);
      const refused: TriedNote[] = [];
      const found = [...topic.found];
      if (typeof proposed === "string") {
        unanswered = true;
        refused.push({ note: file, reason: proposed });
      } else {
        const has = new Set(
          [...topic.course, ...topic.base, ...found].map(({ via }) => viaKey(via)),
        );
        let room = roomIn(topic);
        for (const entry of proposed) {
          const checked = await checkNote(target.rig, id, entry, task, input, ctx.now);
          if (checked.problem !== undefined) {
            refused.push({ note: checked.note, reason: checked.problem.message });
          }
          const key = checked.source === undefined ? undefined : viaKey(checked.source.via);
          if (checked.source !== undefined && key !== undefined && !has.has(key) && room > 0) {
            has.add(key);
            found.push(checked.source);
            room -= 1;
          }
        }
      }
      topic = {
        ...topic,
        found,
        tried: [...topic.tried, ...refused],
        done: refused.length === 0,
      };
      if (isOpen(topic)) {
        soft.push(invalidNotes(id, refused, target));
      }
    }
    progress.set(id, { found: topic.found, tried: topic.tried, done: topic.done });
    const list = listWith(topic);
    if (list !== undefined) {
      lists.set(id, list);
    }
  }
  return {
    output: { writes: await target.writes(lists, ctx.readHead), message: input.output.message },
    soft,
    progress,
    ...(unanswered
      ? { empty: { code: "no_answer", message: "the agent did not finish matching the notes" } }
      : {}),
  };
}
