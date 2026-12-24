import {
  applyChangeSet,
  CURRICULUM_FILE,
  type Curriculum,
  curriculumSchema,
  editYaml,
  type PlannedSource,
  type SiteRules,
  type UpdateSources,
  withDerivedSites,
} from "@learn-rig/contract";
import { isMap, isSeq, parse, type YAMLMap, type YAMLSeq } from "yaml";

/** Edits of the pending change set of `curriculum.yaml` that leave the rest of the file alone. */

export const EDITED_MEANWHILE =
  "the waiting changes were edited while sources were being found; run the command again";

/** Topic ids of the outline after the set, in order; undefined when there is no usable set. */
function topicsAfter(text: string): { order: string[]; curriculum: Curriculum } | undefined {
  const parsed = curriculumSchema.safeParse(parse(text));
  if (!parsed.success || parsed.data.pendingChangeSet === undefined) return undefined;
  const applied = applyChangeSet(text, parsed.data);
  if (applied.diagnostics.length > 0) return undefined;
  const after = curriculumSchema.safeParse(parse(applied.text));
  if (!after.success) return undefined;
  const order = after.data.tracks
    .filter(({ retired }) => !retired)
    .flatMap(({ nodes }) => nodes.filter(({ retired }) => !retired).map(({ id }) => id));
  return { order, curriculum: parsed.data };
}

export type PendingMerge = { readonly text: string } | { readonly problem: string };

/**
 * Replaces the planned sources of the given topics in the pending change set and works its sites
 * out again. Other topics' sources, which another task may have saved meanwhile, stay. `sources`
 * is kept as an empty list when nothing was found, because that says someone looked.
 */
export function mergePendingSources(
  currentText: string,
  change: {
    /** The topics whose sources are replaced, by their id after the set. */
    readonly nodes: readonly string[];
    readonly entries: Readonly<Record<string, readonly PlannedSource[]>>;
  },
  rules: SiteRules,
): PendingMerge {
  const now = topicsAfter(currentText);
  if (now === undefined || change.nodes.some((id) => !now.order.includes(id))) {
    return { problem: EDITED_MEANWHILE };
  }
  const replaced = new Set(change.nodes);
  const kept = (now.curriculum.pendingChangeSet?.sources ?? []).filter(
    ({ node }) => !replaced.has(node),
  );
  const added = change.nodes.map((node) => ({ node, planned: [...(change.entries[node] ?? [])] }));
  return {
    text: setUpdateSources(currentText, withDerivedSites([...kept, ...added], now.order, rules)),
  };
}

/** Writes `sources` and `sites` of the pending set, reusing the YAML of unchanged topics. */
export function setUpdateSources(
  text: string,
  { sources, sites }: { sources: readonly UpdateSources[]; sites: readonly string[] },
): string {
  const old = new Map(
    curriculumSchema
      .parse(parse(text))
      .pendingChangeSet?.sources?.map((entry) => [entry.node, JSON.stringify(entry.planned)]),
  );
  return editYaml(CURRICULUM_FILE, text, (doc) => {
    const set = doc.get("pendingChangeSet", true);
    if (!isMap(set)) throw new Error(EDITED_MEANWHILE);
    const list = set.get("sources", true);
    const items = new Map(
      (isSeq(list) ? list.items : []).flatMap((item) =>
        isMap(item) ? [[item.get("node"), item as YAMLMap] as const] : [],
      ),
    );
    const seq = doc.createNode([]) as YAMLSeq;
    seq.flow = sources.length === 0;
    seq.items = sources.map((entry) => {
      const item = items.get(entry.node);
      return item !== undefined && old.get(entry.node) === JSON.stringify(entry.planned)
        ? item
        : doc.createNode(JSON.parse(JSON.stringify(entry)));
    });
    set.set("sources", seq);
    if (sites.length === 0) {
      set.delete("sites");
    } else {
      set.set("sites", doc.createNode([...sites], { flow: true }));
    }
  });
}
