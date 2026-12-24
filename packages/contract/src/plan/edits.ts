import { previewUpdate } from "../curriculum/apply-update.js";
import { updateResearchScope } from "../curriculum/parts.js";
import { lessonTopics, viaKey } from "../curriculum/planned.js";
import { rangeExcludesBefore } from "../gates/manifest.js";
import { hostAllowed } from "../gates/source-policy.js";
import { levelIndex, startPageProblem } from "../ids.js";
import type { NodeContent, PlannedEntry, RequestEntry, Rig } from "../model.js";
import {
  type ContractRangeEdit,
  type DeepenEdit,
  type PlanEdit,
  withoutFragment,
} from "../ops/args.js";
import { type ChangeSet, type UpdateSources, usesUpdateFeatures } from "../schemas/change-set.js";
import type { CurriculumNode, Track } from "../schemas/curriculum.js";
import type { PhaseDef } from "../schemas/manifest.js";
import { MAX_AVOIDED_SITES } from "../schemas/research.js";
import { MAX_PLANNED_SOURCES } from "../schemas/sources.js";
import { freeId, toContentId } from "../slug.js";
import { FIELD_SINCE, NODES_DIR, type ResearchField, sourcesPath } from "../version.js";
import { plannedUrlProblem } from "../web-address.js";
import {
  chaptersLosing,
  dropDepth,
  plannedDepths,
  startedParts,
  startsWithBase,
  unmetNeeds,
  withoutChapter,
} from "./parts.js";
import { type CitingLesson, lessonsCiting } from "./records-in-use.js";
import { siteAllowed, siteFromInput, siteOf, waitingSites } from "./sites.js";
import { deepenUpdate, removeNew, type SetEdit, withSet } from "./update-set.js";
import { withDerivedSites } from "./update-sites.js";

/**
 * The exact changes a learner can make to a course's plan (FEAT-025). Pure: `applyPlanEdits`
 * works on copies and never reads a file, a page or the clock. Edits apply in order, and each one
 * sees the result of the ones before it.
 */

/** One edit that cannot be applied. */
export interface PlanEditProblem {
  /** Index in the list of edits. */
  readonly index: number;
  /** Stable, such as `plan.topic.unknown`. */
  readonly code: string;
  readonly message: string;
  /** For `plan.site.cited`: the lessons that must be rewritten first. */
  readonly lessons?: readonly CitingLesson[];
}

/** One line of what changed, or a consequence worth knowing. */
export interface PlanEditNote {
  readonly index: number;
  readonly kind: "change" | "warning";
  readonly code: string;
  readonly message: string;
}

/** A page learn-rig opened for an `add-page` edit. */
export interface OpenedPage {
  /** The final address. */
  readonly url: string;
  readonly title: string;
  readonly mediaType: string;
  readonly openedAt: string;
  /** The page's own date, `YYYY-MM-DD`. */
  readonly published?: string;
  /** Length of the normalized text. */
  readonly chars: number;
}

export interface PlanEditResult {
  readonly problems: readonly PlanEditProblem[];
  readonly notes: readonly PlanEditNote[];
  /** The course after the edits; absent with a problem, or while a page to add isn't opened. */
  readonly next?: Rig;
}

/** Why the learner wants a page they added themselves. */
export const LEARNER_PAGE_REASON = "Added by the learner";

type AnyEdit = PlanEdit | ContractRangeEdit | DeepenEdit;

const quote = (title: string) => `"${title}"`;
const listOf = (titles: readonly string[]) => titles.map(quote).join(", ");
const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What is wrong with an order that must name every item once. */
function orderProblem(given: readonly string[], wanted: readonly string[]): string | undefined {
  const missing = wanted.filter((id) => !given.includes(id));
  const extra = [...new Set(given.filter((id) => !wanted.includes(id)))];
  const twice = [...new Set(given.filter((id, index) => given.indexOf(id) !== index))];
  const parts = [
    ...(missing.length === 0 ? [] : [`missing: ${missing.join(", ")}`]),
    ...(extra.length === 0 ? [] : [`not in use here: ${extra.join(", ")}`]),
    ...(twice.length === 0 ? [] : [`named twice: ${twice.join(", ")}`]),
  ];
  return parts.length === 0 ? undefined : parts.join("; ");
}

type AnswerRequest = Extract<PlanEdit, { type: "answer-request" }>;

/** Problems of a set that go away once its sites are worked out again. */
const SITE_CODES: ReadonlySet<string> = new Set([
  "changeSet.sites.avoided",
  "changeSet.sites.missing",
  "changeSet.sites.unused",
]);

const pageUrl = (text: string) => {
  const given = withoutFragment(text.trim());
  return URL.canParse(given) ? new URL(given).href : given;
};

const EMPTY_FOLDER = {
  layers: [],
  overlays: [],
  practice: [],
  sources: [],
  planned: [],
  requests: [],
} as const;

export function applyPlanEdits(
  rig: Rig,
  edits: readonly AnyEdit[],
  pages: ReadonlyMap<number, OpenedPage> = new Map(),
): PlanEditResult {
  const problems: PlanEditProblem[] = [];
  const notes: PlanEditNote[] = [];
  const manifest = structuredClone(rig.manifest);
  const curriculum = structuredClone(rig.curriculum);
  let research = structuredClone(rig.research);
  const content = new Map(rig.content);
  const approved = curriculum?.status === "approved";
  const labels = manifest.levels.map(({ label }) => label);
  /** Topics that lost a source, with the last edit that took one. */
  const lostSource = new Map<string, number>();
  const removedTopics = new Set<string>();
  const addedPages: { index: number; host: string }[] = [];
  let unopened = false;
  let lastPartEdit: number | undefined;

  const draft = (): Rig => ({ ...rig, manifest, curriculum, content, research });
  const chapters = () => (curriculum?.tracks ?? []).filter(({ retired }) => !retired);
  const findChapter = (id: string) => chapters().find((track) => track.id === id);
  const active = (track: Track) => track.nodes.filter(({ retired }) => !retired);
  const findTopic = (id: string) => {
    for (const track of chapters()) {
      const node = active(track).find((candidate) => candidate.id === id);
      if (node !== undefined) return { track, node };
    }
    return undefined;
  };
  /** The waiting changes were edited, so their sites are worked out again. */
  let setEdited = false;
  /** Topics that lost a source in the waiting changes, with the last edit that took one. */
  const lostInSet = new Map<string, number>();
  const wasStale =
    curriculum?.pendingChangeSet !== undefined && previewUpdate(rig).result.diagnostics.length > 0;
  const putSet = (set: ChangeSet | undefined) => {
    if (curriculum === undefined) return;
    if (set === undefined) delete curriculum.pendingChangeSet;
    else curriculum.pendingChangeSet = set;
    setEdited = true;
  };
  const putSources = (sources: UpdateSources[]) => {
    const set = curriculum?.pendingChangeSet;
    if (set !== undefined) putSet({ ...set, sources });
  };
  /** A topic whose sources the waiting changes hold, by its id after them. */
  const topicInSet = (id: string) => {
    const set = curriculum?.pendingChangeSet;
    if (!approved || set === undefined) return undefined;
    // Without its sources and sites, which are only settled after the last edit.
    const { sources: _sources, sites: _sites, ...bare } = set;
    const now = withSet(draft(), bare);
    const preview = previewUpdate(now);
    const known =
      set.sources?.some(({ node }) => node === id) === true ||
      updateResearchScope(now, preview).some(({ nodes }) => nodes.some((n) => n.id === id));
    const node = preview.after.curriculum?.tracks
      .flatMap(({ nodes }) => nodes)
      .find((candidate) => candidate.id === id);
    if (!known || node === undefined || preview.result.diagnostics.length > 0) return undefined;
    const mine = set.sources?.find((entry) => entry.node === id)?.planned ?? [];
    return { node, all: [...(preview.after.content.get(id)?.planned ?? []), ...mine] };
  };
  const depthName = (level: string) => {
    const label = labels[levelIndex(level) ?? -1];
    return label === undefined ? level : `${label} (${level})`;
  };
  const folderOf = (topic: string): NodeContent =>
    content.get(topic) ?? { folder: topic, ...EMPTY_FOLDER };

  for (const [index, edit] of edits.entries()) {
    const fail = (code: string, message: string, lessons?: readonly CitingLesson[]) => {
      problems.push({ index, code, message, ...(lessons === undefined ? {} : { lessons }) });
    };
    const change = (code: string, message: string) => {
      notes.push({ index, kind: "change", code, message });
    };
    const warn = (code: string, message: string) => {
      notes.push({ index, kind: "warning", code, message });
    };
    const unchanged = (message: string) => warn("plan.unchanged", message);
    const chapterOr = (id: string) => {
      const track = findChapter(id);
      if (track === undefined) {
        fail("plan.chapter.unknown", `There is no chapter ${quote(id)} in this course.`);
      }
      return track;
    };
    const topicOr = (id: string) => {
      const topic = findTopic(id);
      if (topic === undefined) {
        fail("plan.topic.unknown", `There is no topic ${quote(id)} in this course.`);
      }
      return topic;
    };
    /** Topics and depths of an approved course change only through `rig revise`. */
    const refuseApproved = (what: string) => {
      if (approved) {
        fail(
          "plan.approved",
          `The course is approved, so ${what} can't change here. Describe the change with rig revise ${manifest.id} "<what to change>".`,
        );
      }
      return approved;
    };

    /** Takes topics out of the outline with their folders, and repairs what required them. */
    const removeTopics = (gone: readonly CurriculumNode[]) => {
      const removed = new Map(gone.map((node) => [node.id, node.requires]));
      const resolve = (id: string, seen: ReadonlySet<string>): string[] => {
        const requires = removed.get(id);
        if (requires === undefined) return [id];
        return requires.flatMap((next) =>
          seen.has(next) ? [] : resolve(next, new Set([...seen, next])),
        );
      };
      const titles = new Map(
        (curriculum?.tracks ?? []).flatMap(({ nodes }) => nodes.map((n) => [n.id, n.title])),
      );
      for (const track of curriculum?.tracks ?? []) {
        track.nodes = track.nodes.filter(({ id }) => !removed.has(id));
        for (const node of track.nodes) {
          if (!node.requires.some((id) => removed.has(id))) continue;
          const next = [...new Set(node.requires.flatMap((id) => resolve(id, new Set([id]))))];
          node.requires = next.filter((id) => id !== node.id);
          change(
            "plan.requires",
            node.requires.length === 0
              ? `${quote(node.title)} no longer needs another topic first.`
              : `${quote(node.title)} now needs ${listOf(node.requires.map((id) => titles.get(id) ?? id))} first.`,
          );
        }
      }
      for (const id of removed.keys()) {
        content.delete(id);
        lostSource.delete(id);
        removedTopics.add(id);
      }
    };
    const written = (node: CurriculumNode) => (content.get(node.id)?.layers.length ?? 0) > 0;
    const setPlanned = (topic: string, planned: readonly PlannedEntry[]) => {
      content.set(topic, { ...folderOf(topic), planned });
    };

    const blockSite = (asked: string): void => {
      const input = siteFromInput(asked);
      if ("problem" in input) {
        fail("plan.site.invalid", `${quote(asked)} ${input.problem}.`);
        return;
      }
      const { site } = input;
      const on = (url: string) => hostAllowed(siteOf(url) ?? "", [site]);
      const inSet = curriculum?.pendingChangeSet?.sources ?? [];
      const titleInSet = new Map(
        inSet.map(({ node }) => [node, topicInSet(node)?.node.title ?? node]),
      );
      const citing = lessonsCiting({ content }, site);
      if (citing.length > 0) {
        const titles = new Map(
          (curriculum?.tracks ?? []).flatMap(({ nodes }) => nodes.map((n) => [n.id, n.title])),
        );
        const lessons = citing.map(
          ({ topic, level }) => `${quote(titles.get(topic) ?? topic)} at ${depthName(level)}`,
        );
        fail(
          "plan.site.cited",
          `${site} can't be blocked yet, because these lessons cite it: ${lessons.join(", ")}. Remove the site's pages from the plan, rewrite those lessons, then block the site.`,
          citing,
        );
        return;
      }
      const avoid = research?.avoid ?? [];
      const covered = hostAllowed(site, avoid);
      if (!covered && avoid.length >= MAX_AVOIDED_SITES) {
        fail("plan.site.invalid", `A course can block at most ${MAX_AVOIDED_SITES} sites.`);
        return;
      }
      const before = notes.length;
      if (!covered) {
        research = {
          ...(research ?? { leftOut: [], references: [], questions: [] }),
          avoid: [...avoid, site],
        };
        change("plan.site.blocked", `Blocked ${site} and every site below it.`);
      }
      const { web } = manifest.sourcePolicy;
      web.domains = web.domains.filter((domain) => !hostAllowed(domain, [site]));
      const pagesGone = new Map<string, number>();
      let recordsGone = 0;
      for (const [topic, folder] of content) {
        const planned = folder.planned.filter(({ via }) => via.type !== "web" || !on(via.url));
        const sources = folder.sources.filter(({ via }) => via.type !== "web" || !on(via.url));
        if (planned.length + sources.length < folder.planned.length + folder.sources.length) {
          content.set(topic, { ...folder, planned, sources });
        }
        if (planned.length < folder.planned.length) {
          pagesGone.set(topic, folder.planned.length - planned.length);
          lostSource.set(topic, index);
        }
        recordsGone += folder.sources.length - sources.length;
      }
      const kept = inSet.map(({ node, planned }) => {
        const left = planned.filter(({ via }) => via.type !== "web" || !on(via.url));
        if (left.length < planned.length) {
          pagesGone.set(node, (pagesGone.get(node) ?? 0) + planned.length - left.length);
          lostInSet.set(node, index);
        }
        return { node, planned: left };
      });
      if (kept.some(({ planned }, at) => planned.length !== inSet[at]?.planned.length)) {
        putSources(kept);
      }
      if (pagesGone.size > 0) {
        const count = [...pagesGone.values()].reduce((sum, n) => sum + n, 0);
        const topics = [...pagesGone.keys()].map(
          (id) => titleInSet.get(id) ?? findTopic(id)?.node.title ?? id,
        );
        change(
          "plan.pages.removed",
          `Removed ${plural(count, "planned page")} on ${site} from ${listOf(topics)}.`,
        );
      }
      const starts = manifest.startPages ?? [];
      const startsLeft = starts.filter((url) => !on(url));
      if (startsLeft.length < starts.length) {
        if (startsLeft.length === 0) delete manifest.startPages;
        else manifest.startPages = startsLeft;
        change(
          "plan.start-pages.removed",
          `Removed ${plural(starts.length - startsLeft.length, "starting page")} on ${site}.`,
        );
      }
      if (recordsGone > 0) {
        change(
          "plan.records.removed",
          `Removed ${plural(recordsGone, "saved source")} on ${site} that no lesson cites.`,
        );
      }
      if (notes.length === before) {
        unchanged(`${site} is already blocked.`);
      }
      const parents = web.domains.filter((domain) => hostAllowed(site, [domain]));
      if (parents.length > 0) {
        warn(
          "plan.site.parent-allowed",
          `${parents.join(", ")} ${parents.length === 1 ? "is" : "are"} still allowed.`,
        );
      }
    };
    const allowSite = (asked: string): void => {
      const input = siteFromInput(asked);
      if ("problem" in input) {
        fail("plan.site.invalid", `${quote(asked)} ${input.problem}.`);
        return;
      }
      const { site } = input;
      const avoid = research?.avoid ?? [];
      const parent = avoid.find((entry) => entry !== site && hostAllowed(site, [entry]));
      if (parent !== undefined) {
        fail(
          "plan.site.blocked",
          `${parent} is blocked and covers ${site}. Allow ${parent} first.`,
        );
        return;
      }
      const wasBlocked = avoid.includes(site);
      if (wasBlocked && research !== undefined) {
        research = { ...research, avoid: avoid.filter((entry) => entry !== site) };
      }
      const { web } = manifest.sourcePolicy;
      const had = web.domains.includes(site);
      if (!had) web.domains = [...web.domains, site];
      if (had && !wasBlocked) {
        unchanged(`${site} is already allowed.`);
      } else {
        change("plan.site.allowed", `Allowed ${site} and every site below it.`);
      }
      const narrower = avoid.filter((entry) => entry !== site && hostAllowed(entry, [site]));
      if (narrower.length > 0) {
        warn(
          "plan.site.still-blocked",
          `${narrower.join(", ")} ${narrower.length === 1 ? "stays" : "stay"} blocked.`,
        );
      }
    };
    const addPage = (id: string, address: string): void => {
      const waiting = topicInSet(id);
      const topic = waiting ?? topicOr(id);
      if (topic === undefined) return;
      const { node } = topic;
      if (node.role === "boss") {
        fail(
          "plan.topic.role",
          `${quote(node.title)} is a challenge. It is written from the chapter's lessons, so it has no pages of its own.`,
        );
        return;
      }
      const asked = pageAddress(address);
      if ("problem" in asked) {
        fail("plan.page.invalid", `${quote(address)} ${asked.problem}.`);
        return;
      }
      const page = pages.get(index);
      const url = page?.url ?? asked.url;
      const host = siteOf(url) ?? "";
      const blocker = research?.avoid.find((entry) => hostAllowed(host, [entry]));
      const planned = waiting?.all ?? folderOf(node.id).planned;
      const via = { type: "web", tool: "web", url } as const;
      if (blocker !== undefined) {
        fail(
          "plan.site.blocked",
          `${blocker} is blocked for this course${host === blocker ? "" : ` and covers ${host}`}. Allow it first, or choose a page on another site.`,
        );
      } else if (planned.some((source) => viaKey(source.via) === viaKey(via))) {
        fail("plan.page.duplicate", `${url} is already planned for ${quote(node.title)}.`);
      } else if (planned.length >= MAX_PLANNED_SOURCES) {
        fail(
          "plan.page.invalid",
          `${quote(node.title)} already has ${MAX_PLANNED_SOURCES} sources, the most a topic can have. Remove one first.`,
        );
      } else {
        unopened ||= page === undefined;
        const title = page?.title ?? host;
        const used = new Set(planned.map(({ id }) => id));
        const added = {
          id: freeId(toContentId(title, "source"), used),
          via,
          title,
          mediaType: page?.mediaType ?? "text/html",
          why: LEARNER_PAGE_REASON,
          openedAt: page?.openedAt ?? "",
          ...(page?.published === undefined ? {} : { published: page.published }),
          chars: page?.chars ?? 0,
        };
        if (waiting === undefined) {
          const place = { file: sourcesPath(node.id), index: planned.length };
          setPlanned(node.id, [...folderOf(node.id).planned, { ...added, ...place }]);
          addedPages.push({ index, host });
        } else {
          const sources = curriculum?.pendingChangeSet?.sources ?? [];
          const mine = sources.find((entry) => entry.node === node.id)?.planned ?? [];
          putSources([
            ...sources.filter((entry) => entry.node !== node.id),
            { node: node.id, planned: [...mine, added] },
          ]);
        }
        change(
          "plan.page.added",
          page === undefined
            ? `Add ${url} to ${quote(node.title)}.`
            : `Added ${quote(title)} (${host}) to ${quote(node.title)}.`,
        );
      }
    };
    const changeSet = (code: string, result: SetEdit): void => {
      if ("code" in result) {
        fail(result.code, result.message);
      } else {
        putSet(result.set);
        change(code, result.message);
      }
    };
    /** Changes the requests of every topic; `undefined` deletes one. */
    const mapRequests = (next: (topic: string, r: RequestEntry) => RequestEntry | undefined) => {
      let found = 0;
      for (const [topic, folder] of content) {
        const requests = folder.requests.flatMap((request) => next(topic, request) ?? []);
        const same = requests.every((request, i) => request === folder.requests[i]);
        if (requests.length === folder.requests.length && same) continue;
        found += folder.requests.length - requests.length;
        content.set(topic, { ...folder, requests });
      }
      return found;
    };
    const answerRequest = ({ target, answer }: AnswerRequest): void => {
      const failed = problems.length;
      if (target.type === "site") {
        const input = siteFromInput(target.host);
        if ("problem" in input) {
          fail("plan.site.invalid", `${quote(target.host)} ${input.problem}.`);
          return;
        }
        const { site } = input;
        if (answer === "allow") {
          allowSite(site);
          return;
        }
        if (answer === "refuse") {
          blockSite(site);
          if (problems.length > failed) return;
        } else if (
          !siteAllowed(site, {
            domains: manifest.sourcePolicy.web.domains,
            blocked: research?.avoid ?? [],
          })
        ) {
          fail("plan.request.open", `${site} isn't allowed yet. Allow it or refuse it.`);
          return;
        }
        const gone = mapRequests((_topic, request) =>
          "site" in request &&
          (answer === "refuse" ? hostAllowed(request.site, [site]) : request.site === site)
            ? undefined
            : request,
        );
        if (gone > 0) {
          change("plan.request.removed", `Removed ${plural(gone, "request")} for ${site}.`);
        } else if (answer === "dismiss") {
          fail("plan.request.unknown", `No lesson asked for ${site}.`);
        }
        return;
      }

      const url = pageUrl(target.url);
      const asks = (topic: string, request: RequestEntry) =>
        "page" in request &&
        pageUrl(request.page) === url &&
        (target.node === undefined || target.node === topic);
      const asking = [...content].filter(([topic, { requests }]) =>
        requests.some((request) => asks(topic, request)),
      );
      // A lesson that wasn't written left its request only in a job log.
      const topics =
        asking.length > 0 || target.node === undefined
          ? asking.map(([topic]) => topic)
          : answer === "allow"
            ? [target.node]
            : [];
      if (topics.length === 0) {
        fail("plan.request.unknown", `No lesson asked for ${url}.`);
        return;
      }
      if (answer === "allow") {
        const page = pages.get(index);
        const opened = page?.url ?? url;
        for (const topic of topics) addPage(topic, url);
        if (problems.length > failed) return;
        const host = siteOf(opened) ?? "";
        const { domains } = manifest.sourcePolicy.web;
        if (!siteAllowed(host, { domains, blocked: research?.avoid ?? [] })) allowSite(host);
        // The page may have moved; the request names the address that was saved.
        mapRequests((topic, request) =>
          asks(topic, request) && "page" in request && request.page !== opened
            ? { ...request, page: opened }
            : request,
        );
        return;
      }
      const planned = topics.every((topic) =>
        folderOf(topic).planned.some(({ via }) => via.type === "web" && pageUrl(via.url) === url),
      );
      if (answer === "dismiss" && !planned) {
        fail("plan.request.open", `${url} isn't in the plan yet. Add it or refuse it.`);
        return;
      }
      const gone = mapRequests((topic, request) => (asks(topic, request) ? undefined : request));
      change("plan.request.removed", `Removed ${plural(gone, "request")} for ${url}.`);
    };

    switch (edit.type) {
      case "contract-range":
        break;

      case "remove-topic": {
        if (refuseApproved("its topics")) break;
        const topic = topicOr(edit.topic);
        if (topic === undefined) break;
        const { track, node } = topic;
        if (node.role !== "concept") {
          const role = node.role === "overview" ? "overview" : "challenge";
          fail(
            "plan.topic.role",
            `${quote(node.title)} is the ${role} of ${quote(track.title)}, and every chapter keeps its ${role}. Remove the chapter instead.`,
          );
        } else if (active(track).filter(({ role }) => role === "concept").length === 1) {
          fail(
            "plan.topic.last",
            `${quote(node.title)} is the last topic of ${quote(track.title)}. Remove the chapter instead.`,
          );
        } else if (written(node)) {
          fail(
            "plan.topic.written",
            `${quote(node.title)} already has a lesson, so it can't be removed here.`,
          );
        } else {
          change("plan.topic.removed", `Removed the topic ${quote(node.title)}.`);
          removeTopics([node]);
        }
        break;
      }

      case "remove-chapter": {
        if (refuseApproved("its chapters")) break;
        const track = chapterOr(edit.chapter);
        if (track === undefined) break;
        const lessons = track.nodes.filter(written);
        if (chapters().length === 1) {
          fail("plan.chapter.last", `${quote(track.title)} is the last chapter of the course.`);
        } else if (lessons.length > 0) {
          fail(
            "plan.topic.written",
            `${quote(track.title)} can't be removed here, because these topics already have a lesson: ${listOf(lessons.map(({ title }) => title))}.`,
          );
        } else if (curriculum !== undefined) {
          change(
            "plan.chapter.removed",
            `Removed the chapter ${quote(track.title)} and its ${plural(active(track).length, "topic")}.`,
          );
          curriculum.tracks = curriculum.tracks.filter(({ id }) => id !== track.id);
          removeTopics(track.nodes);
          manifest.phases = manifest.phases.flatMap((part) => {
            if (!part.args.tracks?.includes(track.id)) return [part];
            const left = withoutChapter(part, track.id, []);
            if (left === undefined) {
              change(
                "plan.part.removed",
                `Removed the part ${quote(part.title)}, which was only for that chapter.`,
              );
            }
            return left ?? [];
          });
          lastPartEdit = index;
        }
        break;
      }

      case "order-topics": {
        if (refuseApproved("the order of its topics")) break;
        const track = chapterOr(edit.chapter);
        if (track === undefined) break;
        const now = active(track);
        const ids = now.map(({ id }) => id);
        const problem = orderProblem(edit.topics, ids);
        const role = (id: string | undefined) => now.find((node) => node.id === id)?.role;
        if (problem !== undefined) {
          fail(
            "plan.order.mismatch",
            `The order of ${quote(track.title)} must name each of its topics once (${problem}).`,
          );
        } else if (role(edit.topics[0]) !== "overview" || role(edit.topics.at(-1)) !== "boss") {
          fail(
            "plan.order.ends",
            `The overview of ${quote(track.title)} stays first and its challenge stays last.`,
          );
        } else if (same(ids, edit.topics)) {
          unchanged(`The topics of ${quote(track.title)} are already in this order.`);
        } else {
          track.nodes = [
            ...edit.topics.flatMap((id) => now.find((node) => node.id === id) ?? []),
            ...track.nodes.filter(({ retired }) => retired),
          ];
          change(
            "plan.topics.ordered",
            `Changed the order of the topics in ${quote(track.title)}.`,
          );
        }
        break;
      }

      case "order-chapters": {
        if (refuseApproved("the order of its chapters")) break;
        const now = chapters();
        const ids = now.map(({ id }) => id);
        const problem = orderProblem(edit.chapters, ids);
        if (problem !== undefined) {
          fail(
            "plan.order.mismatch",
            `The order of the chapters must name each chapter once (${problem}).`,
          );
        } else if (same(ids, edit.chapters)) {
          unchanged("The chapters are already in this order.");
        } else if (curriculum !== undefined) {
          curriculum.tracks = [
            ...edit.chapters.flatMap((id) => now.find((track) => track.id === id) ?? []),
            ...curriculum.tracks.filter(({ retired }) => retired),
          ];
          change("plan.chapters.ordered", "Changed the order of the chapters.");
        }
        break;
      }

      case "drop-depth": {
        if (refuseApproved("the depth of its chapters")) break;
        const track = chapterOr(edit.chapter);
        if (track === undefined) break;
        const depth = levelIndex(edit.level) ?? 0;
        const planned = plannedDepths(manifest.phases, track.id);
        if (depth === 0) {
          fail(
            "plan.depth.base",
            `Every chapter keeps ${depthName("L0")}, because the other lessons build on it.`,
          );
        } else if (!planned.includes(depth)) {
          fail(
            "plan.depth.unknown",
            `No part plans ${depthName(edit.level)} for ${quote(track.title)}.`,
          );
        } else {
          const ids = chapters().map(({ id }) => id);
          manifest.phases = dropDepth(manifest.phases, track, depth, ids);
          const dropped = planned.filter((d) => d >= depth).map((d) => depthName(`L${d}`));
          change(
            "plan.depth.dropped",
            `${quote(track.title)} no longer goes to ${dropped.join(" or ")}. Its challenge stays.`,
          );
          lastPartEdit = index;
        }
        break;
      }

      case "order-parts": {
        const now = manifest.phases;
        const ids = now.map(({ id }) => id);
        const problem = orderProblem(edit.parts, ids);
        const started = approved ? startedParts(draft()) : new Set<string>();
        // Nothing may move in front of a part that has started.
        const passed = edit.parts.find((id, at) =>
          edit.parts
            .slice(at + 1)
            .some((later) => started.has(later) && ids.indexOf(later) < ids.indexOf(id)),
        );
        if (problem !== undefined) {
          fail("plan.order.mismatch", `The order must name each part once (${problem}).`);
        } else if (passed !== undefined) {
          const title = now.find(({ id }) => id === passed)?.title ?? passed;
          fail(
            "plan.part.started",
            `${quote(title)} can't move in front of a part that has started.`,
          );
        } else if (same(ids, edit.parts)) {
          unchanged("The parts are already in this order.");
        } else {
          manifest.phases = edit.parts.flatMap((id) => now.find((part) => part.id === id) ?? []);
          change("plan.parts.ordered", "Changed the build order.");
          lastPartEdit = index;
        }
        break;
      }

      case "remove-part": {
        const part = manifest.phases.find(({ id }) => id === edit.part);
        if (part === undefined) {
          fail("plan.part.unknown", `There is no part ${quote(edit.part)} in this course.`);
        } else if (approved && startedParts(draft()).has(part.id)) {
          fail("plan.part.started", `${quote(part.title)} has started, so it can't be removed.`);
        } else {
          manifest.phases = manifest.phases.filter((other) => other !== part);
          change("plan.part.removed", `Removed the part ${quote(part.title)}.`);
          const losing = chaptersLosing(part, manifest.phases, chapters());
          if (losing.length > 0) {
            warn(
              "plan.part.lost",
              `The course will no longer have ${partContent(part, depthName)} for ${listOf(losing.map(({ title }) => title))}.`,
            );
          }
          lastPartEdit = index;
        }
        break;
      }

      case "block-site":
        blockSite(edit.site);
        break;

      case "allow-site":
        allowSite(edit.site);
        break;

      case "add-page":
        addPage(edit.topic, edit.url);
        break;

      case "remove-page": {
        const given = withoutFragment(edit.url);
        const addresses = new Set([given, ...(URL.canParse(given) ? [new URL(given).href] : [])]);
        const stays = ({ via }: Pick<PlannedEntry, "via">) =>
          via.type !== "web" || !addresses.has(withoutFragment(via.url));
        const waiting = topicInSet(edit.topic);
        const sources = curriculum?.pendingChangeSet?.sources ?? [];
        const mine = sources.find((entry) => entry.node === edit.topic)?.planned ?? [];
        if (waiting !== undefined && !mine.every(stays)) {
          putSources(
            sources.map((entry) =>
              entry.node === edit.topic
                ? { ...entry, planned: entry.planned.filter(stays) }
                : entry,
            ),
          );
          lostInSet.set(edit.topic, index);
          change("plan.page.removed", `Removed ${given} from ${quote(waiting.node.title)}.`);
          break;
        }
        const topic = findTopic(edit.topic) ?? waiting ?? topicOr(edit.topic);
        if (topic === undefined) break;
        const { node } = topic;
        const { planned } = folderOf(node.id);
        const left = planned.filter(stays);
        if (left.length === planned.length) {
          fail("plan.page.unknown", `${given} is not planned for ${quote(node.title)}.`);
        } else {
          setPlanned(node.id, left);
          lostSource.set(node.id, index);
          change("plan.page.removed", `Removed ${given} from ${quote(node.title)}.`);
        }
        break;
      }

      case "discard-update":
        if (curriculum?.pendingChangeSet === undefined) {
          fail("plan.update.none", "No changes are waiting for this course.");
        } else {
          putSet(undefined);
          change(
            "plan.update.discarded",
            "The waiting changes were dropped; the course is as it was.",
          );
        }
        break;

      case "remove-new":
        if (curriculum?.pendingChangeSet === undefined) {
          fail("plan.update.none", "No changes are waiting for this course.");
        } else {
          changeSet("plan.update.removed", removeNew(draft(), edit.id));
        }
        break;

      case "deepen":
        if (approved) {
          changeSet("plan.update.deepened", deepenUpdate(draft(), edit));
        } else {
          fail(
            "plan.update.proposed",
            `This plan isn't approved yet, so it can still change as a whole. Describe the change with rig revise ${manifest.id} "<what to change>".`,
          );
        }
        break;

      case "answer-request":
        answerRequest(edit);
        break;
    }
  }

  const set = curriculum?.pendingChangeSet;
  // Allowing or blocking a site also changes which ones the waiting changes must add.
  const sitesChanged =
    !same(rig.manifest.sourcePolicy.web.domains, manifest.sourcePolicy.web.domains) ||
    !same(rig.research?.avoid ?? [], research?.avoid ?? []);
  if (curriculum !== undefined && set !== undefined && (setEdited || sitesChanged)) {
    const { result } = previewUpdate(draft());
    const [problem] = result.diagnostics.filter(({ code }) => !SITE_CODES.has(code));
    if (problem !== undefined && !wasStale) {
      problems.push({
        index: edits.length - 1,
        code: "plan.update.invalid",
        message: `The waiting changes would no longer fit the course: ${problem.message}.`,
      });
    } else if (set.sources !== undefined) {
      const { sources: _sources, sites: _sites, ...bare } = set;
      const outline = previewUpdate(withSet(draft(), bare)).after.curriculum;
      const order = lessonTopics(outline).map(({ node }) => node.id);
      const { sites: _old, ...rest } = set;
      const { sources, sites } = withDerivedSites(set.sources, order, {
        allowed: manifest.sourcePolicy.web.domains,
        avoided: research?.avoid ?? [],
      });
      putSet({ ...rest, sources, ...(sites.length === 0 ? {} : { sites }) });
    }
  }

  // Consequences that a later edit in the list may have settled.
  const at = (index: number, kind: PlanEditNote["kind"], code: string, message: string) =>
    notes.push({ index, kind, code, message });
  for (const { node } of lessonTopics(curriculum)) {
    const index = lostSource.get(node.id);
    if (index !== undefined && folderOf(node.id).planned.length === 0) {
      at(index, "warning", "plan.topic.no-source", `${quote(node.title)} has no source left.`);
    }
  }
  if (lostInSet.size > 0) {
    const { after } = previewUpdate(draft());
    for (const { node } of lessonTopics(after.curriculum)) {
      const index = lostInSet.get(node.id);
      if (index !== undefined && (after.content.get(node.id)?.planned.length ?? 0) === 0) {
        at(index, "warning", "plan.topic.no-source", `${quote(node.title)} has no source left.`);
      }
    }
  }
  if (approved) {
    const waiting = new Set(waitingSites(draft()).map(({ site }) => site));
    const said = new Set<string>();
    for (const { index, host } of addedPages) {
      if (waiting.has(host) && !said.has(host)) {
        said.add(host);
        at(
          index,
          "warning",
          "plan.site.waiting",
          `Lessons can't read this page yet. Run rig approve ${manifest.id} to allow ${host}.`,
        );
      }
    }
  }
  // The build order is judged once, at the end, and only for problems these edits add.
  if (lastPartEdit !== undefined) {
    if (startsWithBase(rig.manifest.phases) && !startsWithBase(manifest.phases)) {
      problems.push({
        index: lastPartEdit,
        code: "plan.parts.first",
        message: `The first part must write the ${depthName("L0")} lessons, because the other parts build on them.`,
      });
    }
    const before = unmetNeeds(rig);
    for (const [key, { part, chapter, level }] of unmetNeeds(draft())) {
      if (before.has(key)) continue;
      problems.push({
        index: lastPartEdit,
        code: "plan.parts.order",
        message: `${quote(part.title)} needs the ${depthName(level)} lessons of ${quote(chapter.title)}, and no earlier part writes them.`,
      });
    }
  }

  problems.sort((a, b) => a.index - b.index);
  notes.sort((a, b) => a.index - b.index);
  if (problems.length > 0 || unopened) {
    return { problems, notes };
  }
  // Blocking and allowing a site in one list leaves nothing to write down.
  if (rig.research === undefined && research?.avoid.length === 0) {
    research = undefined;
  }
  const fields = usedFields(rig, content, research !== undefined);
  if (fields.size > 0 && !rangeExcludesBefore(manifest.contract, FIELD_SINCE.planned)) {
    manifest.contract = `^${FIELD_SINCE.planned}`;
  }
  if (
    usesUpdateFeatures(curriculum) &&
    !rangeExcludesBefore(manifest.contract, FIELD_SINCE.update)
  ) {
    manifest.contract = `^${FIELD_SINCE.update}`;
  }
  const gone = [...removedTopics].map((id) => `${NODES_DIR}/${id}/`);
  return {
    problems,
    notes,
    next: {
      ...draft(),
      researchFields: fields,
      files: rig.files.filter((file) => !gone.some((folder) => file.startsWith(folder))),
    },
  };
}

/** The problems that show without opening a page. */
export function checkPlanEdits(rig: Rig, edits: readonly AnyEdit[]): readonly PlanEditProblem[] {
  return applyPlanEdits(rig, edits).problems;
}

/** The address a page is opened and saved under, or why it can't be one. */
export function pageAddress(text: string): { readonly url: string } | { readonly problem: string } {
  const given = withoutFragment(text.trim());
  const problem = startPageProblem(given) ?? plannedUrlProblem(given);
  if (problem !== undefined) return { problem };
  const { href } = new URL(given);
  if (href.length > 2000) return { problem: "is longer than 2,000 characters" };
  return "problem" in siteFromInput(href) ? { problem: "must be on a public site" } : { url: href };
}

/** What a part writes, in the learner's words. */
function partContent(part: PhaseDef, depthName: (level: string) => string): string {
  const { level, what, bridgesOnly } = part.args;
  const depth = level === undefined ? "" : ` at ${depthName(level)}`;
  if (part.op === "author") return `${bridgesOnly === true ? "comparisons" : "lessons"}${depth}`;
  return what === "scenarios" ? "a challenge" : `flashcards${depth}`;
}

/** The additions of Rig Contract 1.3 the course uses after the edits. */
function usedFields(
  rig: Rig,
  content: ReadonlyMap<string, NodeContent>,
  research: boolean,
): ReadonlySet<ResearchField> {
  const folders = [...content.values()];
  return new Set<ResearchField>([
    ...(folders.some(({ planned }) => planned.length > 0) ? (["planned"] as const) : []),
    ...(rig.researchFields.has("requests") ? (["requests"] as const) : []),
    ...(research ? (["research"] as const) : []),
  ]);
}
