import {
  error,
  isCounted,
  isThin,
  lessonTopics,
  MAX_PLANNED_SOURCES,
  type PlannedSource,
  type ResearchArgs,
  type Rig,
  rangeExcludesBefore,
  researchArgsSchema,
  shortTopics,
  type Track,
  viaKey,
} from "@learn-rig/contract";
import { z } from "zod";
import { PLANNED_SINCE } from "../designer/owned-fields.js";
import { checkProposedPages, type ProposedPage } from "../research/check-proposed.js";
import { hasOwnSources, stageNotes, takesNotes, verifyNotes } from "../research/notes.js";
import {
  COURSE_FILE,
  courseFile,
  hasNewSources,
  NOTE_FILE,
  PLANNED_DIR,
  stillNeeded,
  TOPICS_FILE,
  type TopicWork,
  type TriedPage,
  topicsFile,
} from "../research/stage.js";
import { setPlannedSources, withPlannedIds } from "../sources/sources-file.js";
import type { AgentOpDefinition, OpContext, TaskPlan, VerifyResult } from "./types.js";

/**
 * `research` (FEAT-024): finds sources for the topics of a course, one task per chapter. The
 * agent searches the open web and proposes pages; learn-rig opens each one and stores what it
 * can read as planned sources. It never changes the outline, the lessons or the source policy.
 *
 * With `mode: "notes"` it matches the learner's own sources instead, in a closed run without any
 * web access (`research/notes.ts`). The two never share a run.
 */

/**
 * Per chapter, shared by its attempts: the most expensive chapter of the trial ($1.60) times 1.5,
 * rounded up to a whole dollar (FEAT-024 TASK-012).
 */
export const RESEARCH_BUDGET_USD = 3;

/** New counted pages one topic keeps, besides one page for each comparison. */
const MAX_NEW_PAGES = 4;
/** Pages with little text a topic keeps: they are shown, but don't count. */
const MAX_NEW_THIN = 2;
const MAX_PROPOSED = 20;
const MAX_REASONS = 6;
const MAX_REASON_CHARS = 250;

const proposedFileSchema = z
  .array(
    z.object({
      url: z.string().min(1).max(2048),
      title: z.string().nullish(),
      why: z.string().default(""),
      bridge: z.string().nullish(),
    }),
  )
  .max(MAX_PROPOSED);

/** What the attempts of one chapter found, by topic id. */
type Progress = ReadonlyMap<string, Pick<TopicWork, "found" | "tried">>;

function chapterOf(rig: Rig | undefined, task: TaskPlan): { rig: Rig; track: Track } {
  const track = rig?.curriculum?.tracks.find(({ id }) => id === task.id);
  if (rig === undefined || track === undefined) {
    throw new Error(`the course has no chapter ${task.id}`);
  }
  return { rig, track };
}

/** The chapter's topics with what they have and what this job found so far. */
function workOf(ctx: OpContext<ResearchArgs>, task: TaskPlan, progress: unknown): TopicWork[] {
  const { rig } = chapterOf(ctx.head, task);
  return task.nodes.map((id) => {
    const planned = rig.content.get(id)?.planned ?? [];
    const isReplaced = (source: PlannedSource) => ctx.args.redo && source.via.type === "web";
    return {
      id,
      base: planned.filter((source) => !isReplaced(source)),
      replaced: planned.filter(isReplaced),
      ...((progress as Progress | undefined)?.get(id) ?? { found: [], tried: [] }),
    };
  });
}

interface Proposals {
  readonly pages: ProposedPage[];
  /** Why a topic's file, or a page in it, can't be used, by topic. */
  readonly problems: Map<string, TriedPage[]>;
}

/** Reads the agent's files. A file that can't be used is a problem of its own topic only. */
function readProposals(
  files: Readonly<Record<string, string>>,
  topics: readonly TopicWork[],
  bridges: ReadonlySet<string>,
): Proposals {
  const pages: ProposedPage[] = [];
  const problems = new Map<string, TriedPage[]>();
  for (const { id } of topics) {
    const file = `${PLANNED_DIR}/${id}.json`;
    const text = files[file];
    if (text === undefined) {
      problems.set(id, [{ url: file, reason: "the file is missing" }]);
      continue;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      problems.set(id, [{ url: file, reason: "the file is not valid JSON" }]);
      continue;
    }
    const parsed = proposedFileSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue?.path.join(".") ?? "";
      problems.set(id, [
        { url: file, reason: `the file has the wrong format (${where}: ${issue?.message})` },
      ]);
      continue;
    }
    for (const { url, title, why, bridge } of parsed.data) {
      if (bridge != null && !bridges.has(bridge)) {
        const reason = "its `bridge` is not one of the comparisons in course.json";
        problems.set(id, [...(problems.get(id) ?? []), { url, reason }]);
        continue;
      }
      pages.push({
        topic: id,
        url,
        why,
        ...(title == null ? {} : { title }),
        ...(bridge == null ? {} : { bridge }),
      });
    }
  }
  return { pages, problems };
}

type NewPage = Omit<PlannedSource, "id">;

/** Adds readable pages to what a topic has, within the limits. */
function keepPages(topic: TopicWork, pages: readonly NewPage[]): NewPage[] {
  const has = [...topic.base, ...topic.found];
  const reads = new Set(has.map(({ via }) => viaKey(via)));
  const compared = new Set(has.map(({ bridge }) => bridge));
  const found = [...topic.found];
  let counted = found.filter(isCounted).length;
  let thin = found.filter((page) => page.bridge === undefined && isThin(page)).length;
  for (const page of pages) {
    const key = viaKey(page.via);
    if (reads.has(key)) {
      continue;
    }
    if (page.bridge !== undefined) {
      if (compared.has(page.bridge)) continue;
      compared.add(page.bridge);
    } else if (isThin(page)) {
      if (thin >= MAX_NEW_THIN) continue;
      thin += 1;
    } else {
      if (counted >= MAX_NEW_PAGES) continue;
      counted += 1;
    }
    reads.add(key);
    found.push(page);
  }
  return found;
}

/** The topic's list to store. Old pages with little text make way when the list is full. */
function plannedList(topic: TopicWork): PlannedSource[] {
  const kept = [...topic.base, ...(hasNewSources(topic) ? [] : topic.replaced)];
  const known = new Set(kept.map(({ via }) => viaKey(via)));
  const added = topic.found.filter(({ via }) => !known.has(viaKey(via)));
  // Pages that count first, so a full list never loses one to a page that doesn't.
  added.sort((a, b) => Number(isCounted(b)) - Number(isCounted(a)));
  for (let i = kept.length - 1; i >= 0 && kept.length + added.length > MAX_PLANNED_SOURCES; i--) {
    if (isThin(kept[i] as PlannedSource)) {
      kept.splice(i, 1);
    }
  }
  const room = Math.max(MAX_PLANNED_SOURCES - kept.length, 0);
  return [...kept, ...withPlannedIds(kept, added.slice(0, room))];
}

const cut = (text: string) =>
  text.length > MAX_REASON_CHARS ? `${text.slice(0, MAX_REASON_CHARS - 1)}…` : text;

function shortTopic(topic: TopicWork, reasons: readonly TriedPage[]) {
  const file = `nodes/${topic.id}/sources.yaml`;
  const needed = stillNeeded(topic);
  const why = reasons
    .slice(0, MAX_REASONS)
    .map(({ url, reason }) => ` ${cut(url)}: ${cut(reason.replace(/\.$/, ""))}.`)
    .join("");
  return error(
    "research.topic.short",
    file,
    "planned",
    `the topic \`${topic.id}\` needs ${needed} more ${needed === 1 ? "source" : "sources"}.${why}`,
  );
}

/** Why the course can't hold planned sources yet: its range admits versions without them. */
export function researchRangeProblem(rig: Rig): string | undefined {
  return rangeExcludesBefore(rig.manifest.contract, PLANNED_SINCE)
    ? undefined
    : `planned sources need the contract range \`^${PLANNED_SINCE}\`; run \`rig research\`, which raises it first`;
}

export const researchOp: AgentOpDefinition<ResearchArgs> = {
  name: "research",
  version: "1.1.0",
  mode: "agent",
  argsSchema: researchArgsSchema as z.ZodType<ResearchArgs>,
  // It only proposes sources, so it also works on a proposed outline.
  requiresApproved: false,
  defaultBudgetUsd: RESEARCH_BUDGET_USD,
  capabilities: {
    files: { read: true, write: true },
    sources: false,
    webSearch: true,
    openWeb: true,
  },
  capabilitiesFor({ args }) {
    return args.mode === "notes"
      ? { ...researchOp.capabilities, sources: true, webSearch: false, openWeb: false }
      : researchOp.capabilities;
  },
  policyFor({ args }, policy) {
    return args.mode === "notes" ? { ...policy, web: { domains: [], search: false } } : policy;
  },
  // The notes are the learner's own; the log keeps which ones were read, not what they say.
  redactAgentContent: ({ mode }) => mode === "notes",
  savesPartialWork: true,
  skill: "research",
  checkArgs(args, rig) {
    if (rig === undefined) {
      return [];
    }
    const chapters = (rig.curriculum?.tracks ?? []).filter(({ retired }) => !retired);
    const problems = [...new Set(args.tracks ?? [])]
      .filter((id) => !chapters.some((track) => track.id === id))
      .map(
        (id) =>
          `the course has no chapter \`${id}\` (chapters: ${chapters.map((track) => track.id).join(", ")})`,
      );
    const topics = new Set(lessonTopics(rig.curriculum).map(({ node }) => node.id));
    problems.push(
      ...[...new Set(args.topics ?? [])]
        .filter((id) => !topics.has(id))
        .map((id) => `the course has no topic \`${id}\` that needs sources`),
    );
    const range = researchRangeProblem(rig);
    return range === undefined ? problems : [...problems, range];
  },
  async planTasks({ args, head }) {
    if (head === undefined) {
      return [];
    }
    const chosen = args.tracks === undefined ? undefined : new Set(args.tracks);
    const short = new Set(shortTopics(head));
    const named = args.topics === undefined ? undefined : new Set(args.topics);
    const wanted = (id: string) =>
      named?.has(id) !== false &&
      (args.mode === "notes"
        ? hasOwnSources(head) && takesNotes(head, id, args.redo)
        : args.redo || short.has(id));
    const chapters = new Map<string, string[]>();
    for (const { track, node } of lessonTopics(head.curriculum)) {
      if (chosen?.has(track.id) === false || !wanted(node.id)) {
        continue;
      }
      chapters.set(track.id, [...(chapters.get(track.id) ?? []), node.id]);
    }
    return [...chapters].map(([id, nodes]) => ({ id, scope: `track:${id}`, nodes }));
  },
  describePlan({ args, head }, tasks, budgetUsd) {
    const titles = new Map(head?.curriculum?.tracks.map(({ id, title }) => [id, title]));
    return tasks.length === 0
      ? []
      : [
          `${args.mode === "notes" ? "Matching your own notes, without any web access" : "Finding sources"}, with a limit of $${budgetUsd.toFixed(2)} for each chapter:`,
          ...tasks.map(
            ({ id, nodes }) =>
              `  ${titles.get(id) ?? id}: ${nodes.length} ${nodes.length === 1 ? "topic" : "topics"}`,
          ),
        ];
  },
  async stage(ctx, task, progress, folders = []) {
    const { rig, track } = chapterOf(ctx.head, task);
    const { note } = ctx.args;
    const guided = (staged: { files: Record<string, string>; prompt: string }) =>
      note === undefined
        ? staged
        : {
            files: { ...staged.files, [NOTE_FILE]: `${note}\n` },
            prompt: `${staged.prompt}\nThe learner asked for a change in ${NOTE_FILE}. Follow what it says about these topics and their sources.`,
          };
    if (ctx.args.mode === "notes") {
      return guided(stageNotes(rig, track, task, ctx.args.redo, progress, folders));
    }
    const open = workOf(ctx, task, progress).filter((topic) => stillNeeded(topic) > 0);
    return guided({
      files: { [COURSE_FILE]: courseFile(rig), [TOPICS_FILE]: topicsFile(rig, track, open) },
      prompt: [
        `Find sources for the ${open.length === 1 ? "topic" : `${open.length} topics`} in ${TOPICS_FILE}, following your instructions.`,
        `${COURSE_FILE} says who the course is for. Write ${PLANNED_DIR}/<topic id>.json for each`,
        "topic as soon as you finish it.",
      ].join("\n"),
    });
  },
  /** Hands the agent's own files to `verify`, which turns them into `sources.yaml` files. */
  async collect(ctx, task, staging) {
    const files: Record<string, string> = {};
    for (const id of task.nodes) {
      const file = `${PLANNED_DIR}/${id}.json`;
      const text = await staging.read(file);
      if (text !== undefined) {
        files[file] = text;
      }
    }
    const what = ctx.args.mode === "notes" ? "your notes" : "sources";
    return { writes: {}, proposed: files, message: `${what} for ${task.id}` };
  },
  async verify(ctx, task, input): Promise<VerifyResult> {
    const { rig } = chapterOf(ctx.head, task);
    if (ctx.args.mode === "notes") {
      return verifyNotes(ctx, rig, task, input);
    }
    const before = workOf(ctx, task, input.progress);
    // A file for a topic that was not asked for is ignored.
    const asked = before.filter((topic) => stillNeeded(topic) > 0);
    const bridges = new Set(rig.manifest.bridges.map(({ id }) => id));
    const { pages, problems } = readProposals(
      input.output.proposed as Readonly<Record<string, string>>,
      asked,
      bridges,
    );
    const checked = await checkProposedPages({
      taskId: task.id,
      attempt: input.attempt,
      proposed: pages,
      opened: input.opened,
      avoid: input.avoid,
      openPage: input.openPage,
      clock: ctx.now,
      log: input.log,
    });

    const soft = [];
    const after: TopicWork[] = [];
    for (const topic of before) {
      if (!asked.includes(topic)) {
        after.push(topic);
        continue;
      }
      const readable = checked.readable.filter((page) => page.topic === topic.id);
      const refused = checked.refused
        .filter((page) => page.topic === topic.id)
        .map(({ url, problem }) => ({ url, reason: problem.message }));
      const thin = readable
        .filter((page) => page.thin)
        .map(({ url }) => ({ url, reason: "it has too little text to count as a source" }));
      const next: TopicWork = {
        ...topic,
        found: keepPages(
          topic,
          readable.map(({ source }) => source),
        ),
        tried: [...topic.tried, ...refused, ...thin],
      };
      after.push(next);
      if (stillNeeded(next) > 0) {
        soft.push(shortTopic(next, [...(problems.get(topic.id) ?? []), ...refused, ...thin]));
      }
    }

    const writes: Record<string, string> = {};
    for (const topic of after) {
      if (topic.found.length > 0) {
        const file = `nodes/${topic.id}/sources.yaml`;
        writes[file] = setPlannedSources(await ctx.readHead(file), plannedList(topic));
      }
    }
    const progress: Progress = new Map(after.map(({ id, found, tried }) => [id, { found, tried }]));
    return {
      output: { writes, message: input.output.message },
      soft,
      progress,
      empty: { code: "no_sources", message: "no page could be used for any topic of this chapter" },
    };
  },
};
