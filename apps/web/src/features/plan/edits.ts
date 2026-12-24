import {
  type CoursePlan,
  MAX_PLANNED_SOURCES,
  type PlanEdit,
  type SiteRequestView,
} from "@learn-rig/contract";

/** One change a control on the page asks for. */
export type PlanEditIntent =
  | { readonly type: "remove-topic"; readonly topic: string }
  | { readonly type: "remove-chapter"; readonly chapter: string }
  | { readonly type: "move-topic"; readonly topic: string; readonly by: Step }
  | { readonly type: "move-chapter"; readonly chapter: string; readonly by: Step }
  | { readonly type: "move-part"; readonly part: string; readonly by: Step }
  | { readonly type: "remove-part"; readonly part: string }
  | { readonly type: "drop-depth"; readonly chapter: string; readonly level: string }
  | { readonly type: "block-site"; readonly site: string }
  | { readonly type: "allow-site"; readonly site: string }
  | { readonly type: "add-page"; readonly topic: string; readonly url: string }
  | { readonly type: "remove-page"; readonly topic: string; readonly url: string }
  | Extract<PlanEdit, { type: "answer-request" }>
  | { readonly type: "remove-new"; readonly id: string }
  | { readonly type: "discard-update" };
/** Up or down by one. */
export type Step = -1 | 1;

type Item = { readonly id: string };
const idsOf = (items: readonly Item[]) => items.map(({ id }) => id);

function moved(ids: readonly string[], id: string, by: Step): string[] {
  const from = ids.indexOf(id);
  const next = [...ids];
  const other = next[from + by];
  if (from < 0 || other === undefined) return next;
  next[from] = other;
  next[from + by] = id;
  return next;
}

const chapterOf = (plan: CoursePlan, topic: string) =>
  plan.chapters.find(({ topics }) => topics.some(({ id }) => id === topic));

function toEdit(intent: PlanEditIntent, plan: CoursePlan): PlanEdit {
  switch (intent.type) {
    case "move-topic": {
      const chapter = chapterOf(plan, intent.topic);
      return {
        type: "order-topics",
        chapter: chapter?.id ?? "",
        topics: moved(idsOf(chapter?.topics ?? []), intent.topic, intent.by),
      };
    }
    case "move-chapter":
      return {
        type: "order-chapters",
        chapters: moved(idsOf(plan.chapters), intent.chapter, intent.by),
      };
    case "move-part":
      return { type: "order-parts", parts: moved(idsOf(plan.parts), intent.part, intent.by) };
    default:
      return intent;
  }
}

/** The only place that knows how a `plan-edit` task takes its edits. One change per task. */
export const toPlanEditArgs = (intent: PlanEditIntent, plan: CoursePlan) => ({
  edits: [toEdit(intent, plan)],
});

/**
 * Why an edit would be refused, so its control isn't offered. `fixed` is a rule of every plan,
 * such as a chapter's overview that stays first.
 */
export type BlockedReason = "approved" | "cited" | "started" | "written" | "fixed";

export function editBlocked(intent: PlanEditIntent, plan: CoursePlan): BlockedReason | undefined {
  const approved = plan.status === "approved";
  switch (intent.type) {
    case "remove-topic":
    case "move-topic": {
      if (approved) return "approved";
      const topics = chapterOf(plan, intent.topic)?.topics ?? [];
      const at = topics.findIndex(({ id }) => id === intent.topic);
      const topic = topics[at];
      if (topic?.role !== "concept") return "fixed";
      if (intent.type === "move-topic")
        return topics[at + intent.by]?.role === "concept" ? undefined : "fixed";
      if (topic.written) return "written";
      return topics.filter(({ role }) => role === "concept").length > 1 ? undefined : "fixed";
    }
    case "remove-chapter":
    case "move-chapter":
    case "drop-depth": {
      if (approved) return "approved";
      const at = plan.chapters.findIndex(({ id }) => id === intent.chapter);
      const chapter = plan.chapters[at];
      if (chapter === undefined) return "fixed";
      if (intent.type === "move-chapter")
        return plan.chapters[at + intent.by] ? undefined : "fixed";
      // The other lessons build on the first depth.
      if (intent.type === "drop-depth")
        return intent.level !== "L0" && chapter.depths.includes(intent.level) ? undefined : "fixed";
      if (plan.chapters.length === 1) return "fixed";
      return chapter.topics.some(({ written }) => written) ? "written" : undefined;
    }
    case "remove-part":
    case "move-part": {
      const at = plan.parts.findIndex(({ id }) => id === intent.part);
      const part = plan.parts[at];
      if (part === undefined) return "fixed";
      if (approved && part.started) return "started";
      if (intent.type === "remove-part") return undefined;
      const other = plan.parts[at + intent.by];
      if (other === undefined) return "fixed";
      return approved && other.started ? "started" : undefined;
    }
    case "block-site":
      return plan.siteAccess.some(({ site, citedBy }) => site === intent.site && citedBy.length > 0)
        ? "cited"
        : undefined;
    case "add-page": {
      const topic = chapterOf(plan, intent.topic)?.topics.find(({ id }) => id === intent.topic);
      return topic && topic.role !== "boss" && topic.sources.length < MAX_PLANNED_SOURCES
        ? undefined
        : "fixed";
    }
    default:
      return undefined;
  }
}

// Ids of the page's own elements, so focus can go back to a control after the page has changed.
export const topicId = (topic: string) => `plan-topic-${topic}`;
export const chapterId = (chapter: string) => `plan-chapter-${chapter}`;
export const menuId = (kind: "topic" | "chapter" | "part", id: string) => `plan-menu-${kind}-${id}`;
export const siteId = (site: string) => `plan-site-${site}`;
export const sourceId = (topic: string, source: string) => `plan-source-${topic}-${source}`;
/** The section with what lessons asked for, which other pages link to. */
export const SITE_REQUESTS = "site-requests";
type RequestTarget = Extract<PlanEdit, { type: "answer-request" }>["target"];
export const requestKey = (target: RequestTarget) =>
  target.type === "site" ? target.host : `${target.node ?? ""} ${target.url}`;
export const requestId = (target: RequestTarget) => `plan-request-${requestKey(target)}`;
/** After an answer: the next request, or the heading when it was the last one. */
export function focusAfterAnswer(
  target: RequestTarget,
  requests: readonly Pick<SiteRequestView, "target">[],
): string[] {
  const at = requests.findIndex((item) => requestKey(item.target) === requestKey(target));
  const next = requests[at + 1];
  return [...(next ? [requestId(next.target)] : []), SITE_REQUESTS, SECTION.approval];
}
/** The button that adds a page to a topic of the waiting changes. */
export const addPageId = (topic: string) => `plan-add-page-${topic}`;
export const SECTION = {
  changes: "plan-changes",
  chapters: "plan-chapters",
  sites: "plan-sites",
  parts: "plan-build-order",
  approval: "plan-approval",
} as const;

/** The item that takes a removed one's place: the next, else the one before. */
function neighbour(items: readonly Item[], id: string): string | undefined {
  const at = items.findIndex((item) => item.id === id);
  return (items[at + 1] ?? items[at - 1])?.id;
}

/** Where focus goes once an edit is saved: the first of these elements that is on the page. */
export function focusAfter(intent: PlanEditIntent, plan: CoursePlan): string[] {
  const after = (kind: "topic" | "chapter" | "part", items: readonly Item[], id: string) => {
    const next = neighbour(items, id);
    return [menuId(kind, id), ...(next === undefined ? [] : [menuId(kind, next)])];
  };
  switch (intent.type) {
    case "remove-topic":
    case "move-topic":
    case "add-page":
      return [
        ...(intent.type === "add-page" ? [addPageId(intent.topic)] : []),
        ...after("topic", chapterOf(plan, intent.topic)?.topics ?? [], intent.topic),
        ...(intent.type === "add-page" ? [SECTION.changes] : []),
        SECTION.chapters,
      ];
    case "remove-page": {
      const sources =
        chapterOf(plan, intent.topic)?.topics.find(({ id }) => id === intent.topic)?.sources ?? [];
      const source = sources.find(({ via }) => via.type === "web" && via.url === intent.url);
      const next = source && neighbour(sources, source.id);
      return [
        ...(source ? [sourceId(intent.topic, source.id)] : []),
        ...(next === undefined ? [] : [sourceId(intent.topic, next)]),
        addPageId(intent.topic),
        menuId("topic", intent.topic),
        SECTION.changes,
        SECTION.chapters,
      ];
    }
    case "answer-request":
      return [SITE_REQUESTS, SECTION.approval];
    case "remove-new":
    case "discard-update":
      return [SECTION.changes, SECTION.approval];
    case "remove-chapter":
    case "move-chapter":
    case "drop-depth":
      return [...after("chapter", plan.chapters, intent.chapter), SECTION.chapters];
    case "remove-part":
    case "move-part":
      return [...after("part", plan.parts, intent.part), SECTION.parts];
    case "block-site":
    case "allow-site":
      return [siteId(intent.site), SECTION.sites];
  }
}
