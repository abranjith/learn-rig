import {
  CURRICULUM_FILE,
  courseUpdate,
  curriculumSchema,
  error,
  isCounted,
  isThin,
  MAX_PLANNED_SOURCES,
  type PlannedSource,
  type ResearchArgs,
  researchArgsSchema,
  type Track,
  viaKey,
} from "@learn-rig/contract";
import { parse } from "yaml";
import { z } from "zod";
import {
  buildOpenWebOutline,
  openWebProblems,
  searchableTopics,
  withHandles,
} from "../designer/open-web.js";
import { checkProposedPages, type ProposedPage } from "../research/check-proposed.js";
import { hasOwnSources, stageNotes, takesNotes, verifyNotes } from "../research/notes.js";
import {
  COURSE_FILE,
  type CourseView,
  courseFile,
  hasNewSources,
  NOTE_FILE,
  outlineView,
  ownView,
  PLANNED_DIR,
  sourcesSoFar,
  stillNeeded,
  TOPICS_FILE,
  type TopicWork,
  type TriedPage,
  topicsFile,
} from "../research/stage.js";
import {
  type ResearchTarget,
  researchRangeProblem,
  targetOf,
  usesHandles,
} from "../research/target.js";
import { withPlannedIds } from "../sources/sources-file.js";
import type { AgentOpDefinition, OpContext, TaskPlan, VerifyResult } from "./types.js";

/**
 * `research` (FEAT-024): finds sources for the topics of a course, one task per chapter. The
 * agent searches the open web and proposes pages; learn-rig opens each one and stores what it
 * can read as planned sources. It never changes the outline, the lessons or the source policy.
 *
 * With `mode: "notes"` it matches the learner's own sources instead, in a closed run without any
 * web access (`research/notes.ts`). The two never share a run.
 *
 * With `pending` it finds sources for the changes that wait for approval, and saves them with
 * those changes (FEAT-030).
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

interface Chapter {
  readonly target: ResearchTarget;
  readonly track: Track;
}

function chapterOf(ctx: OpContext<ResearchArgs>, task: TaskPlan): Chapter {
  const target = ctx.head === undefined ? undefined : targetOf(ctx.head, ctx.args);
  const track = target?.rig.curriculum?.tracks.find(({ id }) => id === task.id);
  if (target === undefined || track === undefined) {
    throw new Error(`the course has no chapter ${task.id}`);
  }
  return { target, track };
}

/** The names a search with these arguments needs. */
const scopeOf = ({ pending, tracks }: ResearchArgs) =>
  ({ for: "sources", pending, chapters: tracks }) as const;

/** What the agent of this task sees of the course. */
function viewOf(ctx: OpContext<ResearchArgs>, task: TaskPlan) {
  const { target, track } = chapterOf(ctx, task);
  if (ctx.head === undefined || !usesHandles(ctx.head, ctx.args)) {
    return { view: ownView(target.rig, track) };
  }
  const staging = buildOpenWebOutline({
    rig: target.rig,
    keepPrivate: ctx.args.keepPrivate,
    chapters: [track.id],
  });
  return { view: outlineView(staging), table: staging.table };
}

const plannedFile = (view: CourseView, topic: string) =>
  `${PLANNED_DIR}/${view.topicName(topic)}.json`;

/** The chapter's topics with what they have and what this job found so far. */
function workOf(ctx: OpContext<ResearchArgs>, task: TaskPlan, progress: unknown): TopicWork[] {
  const { target } = chapterOf(ctx, task);
  return task.nodes.map((id) => {
    const { stored, course } = target.sourcesOf(id);
    const isReplaced = (source: PlannedSource) => ctx.args.redo && source.via.type === "web";
    const replaced = stored.filter(isReplaced);
    return {
      id,
      course,
      base: stored.filter((source) => !isReplaced(source)),
      replaced,
      wantsNew: replaced.length > 0 || target.wantsNew(id),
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
  /** Comparison ids by the name the agent knows. */
  bridges: ReadonlyMap<string, string>,
  view: CourseView,
): Proposals {
  const pages: ProposedPage[] = [];
  const problems = new Map<string, TriedPage[]>();
  for (const { id } of topics) {
    const file = plannedFile(view, id);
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
      const comparison = bridge == null ? undefined : bridges.get(bridge);
      if (bridge != null && comparison === undefined) {
        const reason = "its `bridge` is not one of the comparisons in course.json";
        problems.set(id, [...(problems.get(id) ?? []), { url, reason }]);
        continue;
      }
      pages.push({
        topic: id,
        url,
        why,
        ...(title == null ? {} : { title }),
        ...(comparison === undefined ? {} : { bridge: comparison }),
      });
    }
  }
  return { pages, problems };
}

type NewPage = Omit<PlannedSource, "id">;

/** Adds readable pages to what a topic has, within the limits. */
function keepPages(topic: TopicWork, pages: readonly NewPage[]): NewPage[] {
  const has = sourcesSoFar(topic);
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
  const known = new Set([...topic.course, ...kept].map(({ via }) => viaKey(via)));
  const limit = Math.max(MAX_PLANNED_SOURCES - topic.course.length, 0);
  const added = topic.found.filter(({ via }) => !known.has(viaKey(via)));
  // Pages that count first, so a full list never loses one to a page that doesn't.
  added.sort((a, b) => Number(isCounted(b)) - Number(isCounted(a)));
  for (let i = kept.length - 1; i >= 0 && kept.length + added.length > limit; i--) {
    if (isThin(kept[i] as PlannedSource)) {
      kept.splice(i, 1);
    }
  }
  const room = Math.max(limit - kept.length, 0);
  return [...kept, ...withPlannedIds(kept, added.slice(0, room))];
}

const cut = (text: string) =>
  text.length > MAX_REASON_CHARS ? `${text.slice(0, MAX_REASON_CHARS - 1)}…` : text;

function shortTopic(topic: TopicWork, reasons: readonly TriedPage[], target: ResearchTarget) {
  const { file, field } = target.fileOf(topic.id);
  const needed = stillNeeded(topic);
  const why = reasons
    .slice(0, MAX_REASONS)
    .map(({ url, reason }) => ` ${cut(url)}: ${cut(reason.replace(/\.$/, ""))}.`)
    .join("");
  return error(
    "research.topic.short",
    file,
    field,
    `the topic \`${topic.id}\` needs ${needed} more ${needed === 1 ? "source" : "sources"}.${why}`,
  );
}

export const researchOp: AgentOpDefinition<ResearchArgs> = {
  name: "research",
  version: "1.2.0",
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
  logArgs({ note: _note, ...args }) {
    return args;
  },
  capabilitiesFor({ args }) {
    return args.mode === "notes"
      ? { ...researchOp.capabilities, sources: true, webSearch: false, openWeb: false }
      : researchOp.capabilities;
  },
  policyFor({ args }, policy) {
    return args.mode === "notes" ? { ...policy, web: { domains: [], search: false } } : policy;
  },
  // The agent reads the learner's goal, prior knowledge and notes; the log must not hold them.
  redactAgentContent: true,
  savesPartialWork: true,
  skill: "research",
  checkArgs(args, rig) {
    if (rig === undefined) {
      return [];
    }
    const target = targetOf(rig, args);
    const chapters = (target.rig.curriculum?.tracks ?? []).filter(({ retired }) => !retired);
    const problems = [...new Set(args.tracks ?? [])]
      .filter((id) => !chapters.some((track) => track.id === id))
      .map(
        (id) =>
          `the course has no chapter \`${id}\` (chapters: ${chapters.map((track) => track.id).join(", ")})`,
      );
    const topics = new Set(target.topics.map(({ id }) => id));
    problems.push(
      ...[...new Set(args.topics ?? [])]
        .filter((id) => !topics.has(id))
        .map((id) => `the course has no topic \`${id}\` that needs sources`),
    );
    if (args.pending && rig.curriculum?.pendingChangeSet === undefined) {
      return [];
    }
    const range = researchRangeProblem(rig, args.pending);
    return range === undefined ? problems : [...problems, range];
  },
  async checkRepo({ args, rig }) {
    if (rig === undefined) {
      return [];
    }
    if (args.pending) {
      if (rig.curriculum?.pendingChangeSet === undefined) {
        const message = "there are no waiting changes to research; run rig revise first";
        return [{ exitCode: 3, message }];
      }
      const { problems = [] } = courseUpdate(rig) ?? {};
      if (problems.length > 0) {
        const message = `the waiting changes no longer apply to this course: ${problems.map((d) => d.message).join("; ")}`;
        return [{ exitCode: 3, message }];
      }
    }
    return args.mode === "open" ? openWebProblems(rig, scopeOf(args), args) : [];
  },
  agentDiagnostics(ctx, task, diagnostics) {
    const { table } = viewOf(ctx, task);
    return table === undefined || ctx.args.mode === "notes"
      ? diagnostics
      : withHandles(diagnostics, table);
  },
  async planTasks({ args, head }) {
    if (head === undefined) {
      return [];
    }
    const target = targetOf(head, args);
    const chosen = args.tracks === undefined ? undefined : new Set(args.tracks);
    const mayUse = args.mode === "open" ? searchableTopics(head, scopeOf(args), args) : () => true;
    const named = args.topics === undefined ? undefined : new Set(args.topics);
    const wanted = (id: string) =>
      named?.has(id) !== false &&
      (args.mode === "notes"
        ? hasOwnSources(head) && takesNotes(target.sourcesOf(id), args.redo)
        : mayUse(id) && (args.redo || target.isShort(id)));
    const chapters = new Map<string, string[]>();
    for (const { track, id } of target.topics) {
      if (chosen?.has(track.id) === false || !wanted(id)) {
        continue;
      }
      chapters.set(track.id, [...(chapters.get(track.id) ?? []), id]);
    }
    return [...chapters].map(([id, nodes]) => ({ id, scope: `track:${id}`, nodes }));
  },
  describePlan({ args, head }, tasks, budgetUsd) {
    const course = head === undefined ? undefined : targetOf(head, args).rig;
    const titles = new Map(course?.curriculum?.tracks.map(({ id, title }) => [id, title]));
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
    const { target, track } = chapterOf(ctx, task);
    const { note } = ctx.args;
    const guided = (staged: { files: Record<string, string>; prompt: string }) =>
      note === undefined
        ? staged
        : {
            files: { ...staged.files, [NOTE_FILE]: `${note}\n` },
            prompt: `${staged.prompt}\nThe learner asked for a change in ${NOTE_FILE}. Follow what it says about these topics and their sources.`,
          };
    if (ctx.args.mode === "notes") {
      return guided(stageNotes(target, track, task, ctx.args.redo, progress, folders));
    }
    const open = workOf(ctx, task, progress).filter((topic) => stillNeeded(topic) > 0);
    const { view } = viewOf(ctx, task);
    return guided({
      files: {
        [COURSE_FILE]: courseFile(target.rig, view),
        [TOPICS_FILE]: topicsFile(target.rig, view, open),
      },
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
    const view = ctx.args.mode === "notes" ? undefined : viewOf(ctx, task).view;
    for (const id of task.nodes) {
      const file = view === undefined ? `${PLANNED_DIR}/${id}.json` : plannedFile(view, id);
      const text = await staging.read(file);
      if (text !== undefined) {
        files[file] = text;
      }
    }
    const what = ctx.args.mode === "notes" ? "your notes" : "sources";
    return { writes: {}, proposed: files, message: `${what} for ${task.id}` };
  },
  async verify(ctx, task, input): Promise<VerifyResult> {
    const { target } = chapterOf(ctx, task);
    if (ctx.args.mode === "notes") {
      return verifyNotes(ctx, target, task, input);
    }
    const { view } = viewOf(ctx, task);
    const before = workOf(ctx, task, input.progress);
    // A file for a topic that was not asked for is ignored.
    const asked = before.filter((topic) => stillNeeded(topic) > 0);
    const bridges = new Map(
      target.rig.manifest.bridges.map(({ id }) => [view.comparisonName(id), id]),
    );
    const { pages, problems } = readProposals(
      input.output.proposed as Readonly<Record<string, string>>,
      asked,
      bridges,
      view,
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
        soft.push(
          shortTopic(next, [...(problems.get(topic.id) ?? []), ...refused, ...thin], target),
        );
      }
    }

    const writes = await target.writes(
      new Map(
        after.flatMap((topic) =>
          topic.found.length > 0 ? [[topic.id, plannedList(topic)] as const] : [],
        ),
      ),
      ctx.readHead,
    );
    const progress: Progress = new Map(after.map(({ id, found, tried }) => [id, { found, tried }]));
    return {
      output: { writes, message: input.output.message },
      soft,
      progress,
      empty: { code: "no_sources", message: "no page could be used for any topic of this chapter" },
    };
  } /** Chapters that finish at the same time all write into the waiting changes. */,
  async rebaseWrites(ctx, task, writes, read) {
    const text = writes[CURRICULUM_FILE];
    if (!ctx.args.pending || ctx.head === undefined || typeof text !== "string") {
      return writes;
    }
    const saved = curriculumSchema.parse(parse(text)).pendingChangeSet?.sources ?? [];
    const mine = saved.filter(({ node }) => task.nodes.includes(node));
    const lists = new Map(mine.map(({ node, planned }) => [node, planned]));
    return { ...writes, ...(await targetOf(ctx.head, ctx.args).writes(lists, read)) };
  },
};
