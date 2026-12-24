import {
  blockedSites,
  CURRICULUM_FILE,
  FIELD_SINCE,
  hasPrivateSources,
  isCounted,
  lessonTopics,
  type PlannedSource,
  previewUpdate,
  type ResearchArgs,
  type Rig,
  rangeExcludesBefore,
  type SiteRules,
  shortTopics,
  type Track,
  updateResearchScope,
} from "@learn-rig/contract";
import { PLANNED_SINCE } from "../designer/owned-fields.js";
import { mergePendingSources } from "../designer/pending-set.js";
import { setPlannedSources } from "../sources/sources-file.js";

/**
 * Where a `research` run gets its topics from and stores what it finds: the course's own
 * `sources.yaml` files, or the changes that wait for approval (FEAT-030). Pure.
 */

export interface TopicSources {
  /** Sources this run may add to and replace. */
  readonly stored: readonly PlannedSource[];
  /** Sources of a topic that is in the course already; they stay where they are. */
  readonly course: readonly PlannedSource[];
}

export interface ResearchTarget {
  /** The course the topics belong to: for waiting changes, as it will be after them. */
  readonly rig: Rig;
  /** Topics that may be researched, in outline order. */
  readonly topics: readonly { readonly track: Track; readonly id: string }[];
  readonly sourcesOf: (id: string) => TopicSources;
  /** True when a search needs to do something for the topic. */
  readonly isShort: (id: string) => boolean;
  /** True when the topic needs a new page, however many it has. */
  readonly wantsNew: (id: string) => boolean;
  /** Where a problem with a topic's sources is. */
  readonly fileOf: (id: string) => { readonly file: string; readonly field: string };
  /** The files after storing these lists. */
  readonly writes: (
    lists: ReadonlyMap<string, readonly PlannedSource[]>,
    read: (path: string) => Promise<string | undefined>,
  ) => Promise<Record<string, string>>;
}

function committed(rig: Rig): ResearchTarget {
  const short = new Set(shortTopics(rig));
  const fileOf = (id: string) => `nodes/${id}/sources.yaml`;
  return {
    rig,
    topics: lessonTopics(rig.curriculum).map(({ track, node }) => ({ track, id: node.id })),
    sourcesOf: (id) => ({ stored: rig.content.get(id)?.planned ?? [], course: [] }),
    isShort: (id) => short.has(id),
    wantsNew: () => false,
    fileOf: (id) => ({ file: fileOf(id), field: "planned" }),
    async writes(lists, read) {
      const out: Record<string, string> = {};
      for (const [id, list] of lists) {
        out[fileOf(id)] = setPlannedSources(await read(fileOf(id)), [...list]);
      }
      return out;
    },
  };
}

export const siteRules = (rig: Rig): SiteRules => ({
  allowed: rig.manifest.sourcePolicy.web.domains,
  avoided: blockedSites(rig),
});

function waiting(rig: Rig): ResearchTarget {
  const preview = previewUpdate(rig);
  const { after, result } = preview;
  const former = new Map(result.renames.map(({ from, to }) => [to, from]));
  const set = rig.curriculum?.pendingChangeSet;
  const entries = new Map(set?.sources?.map(({ node, planned }) => [node, planned]));
  const tracks = new Map(after.curriculum?.tracks.map((track) => [track.id, track]));
  const scope = updateResearchScope(rig, preview);
  const deeper = new Set(
    scope.flatMap(({ nodes }) => nodes.flatMap(({ id, reason }) => (reason === "new" ? [] : id))),
  );
  const short = new Set(shortTopics(after));
  const sourcesOf = (id: string): TopicSources => ({
    stored: entries.get(id) ?? [],
    course: rig.content.get(former.get(id) ?? id)?.planned ?? [],
  });
  const wantsNew = (id: string) => deeper.has(id) && !sourcesOf(id).stored.some(isCounted);
  return {
    rig: after,
    topics: scope.flatMap(({ track: id, nodes }) => {
      const track = tracks.get(id);
      return track === undefined ? [] : nodes.map((node) => ({ track, id: node.id }));
    }),
    sourcesOf,
    isShort: (id) => short.has(id) || wantsNew(id),
    wantsNew,
    fileOf: () => ({ file: CURRICULUM_FILE, field: "pendingChangeSet.sources" }),
    async writes(lists, read) {
      if (lists.size === 0) return {};
      const merged = mergePendingSources(
        (await read(CURRICULUM_FILE)) ?? "",
        { nodes: [...lists.keys()], entries: Object.fromEntries(lists) },
        siteRules(rig),
      );
      if ("problem" in merged) throw new Error(merged.problem);
      return { [CURRICULUM_FILE]: merged.text };
    },
  };
}

const targets = new WeakMap<Rig, Map<boolean, ResearchTarget>>();

export function targetOf(rig: Rig, { pending }: Pick<ResearchArgs, "pending">): ResearchTarget {
  const known = targets.get(rig) ?? new Map<boolean, ResearchTarget>();
  targets.set(rig, known);
  const target = known.get(pending) ?? (pending ? waiting(rig) : committed(rig));
  known.set(pending, target);
  return target;
}

/** Ids of the topics a search would work on. */
export function topicsToResearch(rig: Rig, pending: boolean): string[] {
  const { topics, isShort } = targetOf(rig, { pending });
  return topics.map(({ id }) => id).filter(isShort);
}

/** True when a search shows the course through handles, and only what may be shared. */
export function usesHandles(rig: Rig, { mode, pending }: ResearchArgs): boolean {
  return mode === "open" && (pending || hasPrivateSources(rig));
}

/** Why the course can't hold these sources yet: its range admits versions without them. */
export function researchRangeProblem(rig: Rig, pending = false): string | undefined {
  const since = pending ? FIELD_SINCE.update : PLANNED_SINCE;
  return rangeExcludesBefore(rig.manifest.contract, since)
    ? undefined
    : `planned sources need the contract range \`^${since}\`; run \`rig research\`, which raises it first`;
}
