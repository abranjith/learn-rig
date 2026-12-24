import { z } from "zod";
import { canonicalJson, sha256 } from "../hash.js";
import { contentIdSchema, levelId } from "../ids.js";
import type { Rig } from "../model.js";
import type { SourceVia } from "../schemas/sources.js";
import { previewUpdate } from "./apply-update.js";
import { updateResearchScope } from "./parts.js";
import { lessonTopics } from "./planned.js";

/**
 * The names a search on the open web may use (Rig Contract 1.4). In a course with sources of the
 * learner's own, a name may have come from them, so the learner agrees to the exact list first.
 */

const isPrivate = ({ via }: { readonly via: SourceVia }) => via.type !== "web";

/**
 * True when anything in the course points to the learner's own folders or servers, also for a
 * removed topic. Sources that were taken out of the files by hand leave no trace here.
 */
export function hasPrivateSources(rig: Rig): boolean {
  const { local, mcp } = rig.manifest.sourcePolicy;
  return (
    local.length + mcp.length > 0 ||
    [...rig.content.values()].some(
      ({ sources, planned }) => sources.some(isPrivate) || planned.some(isPrivate),
    ) ||
    (rig.curriculum?.pendingChangeSet?.sources ?? []).some(({ planned }) => planned.some(isPrivate))
  );
}

export const openWebNameSchema = z.strictObject({
  kind: z.enum(["course", "chapter", "topic", "depth"]),
  /** What `--keep-private` takes: the course's, chapter's or topic's id, or a depth such as `l1`. */
  id: contentIdSchema,
  name: z.string(),
  /** The chapter of a topic. */
  chapter: contentIdSchema.optional(),
});
export type OpenWebName = z.infer<typeof openWebNameSchema>;

export type OpenWebScope =
  /** A note about the course: the whole outline, with what already waits for approval. */
  | { readonly for: "outline" }
  /** A search for sources, in these chapters or all of them. */
  | {
      readonly for: "sources";
      readonly pending?: boolean | undefined;
      readonly chapters?: readonly string[] | undefined;
    };

/** Every name an open-web run with this scope could use, in outline order. Pure. */
export function openWebNames(rig: Rig, scope: OpenWebScope): OpenWebName[] {
  const { id, title, levels } = rig.manifest;
  const names: OpenWebName[] = [
    { kind: "course", id, name: title },
    ...levels.map(({ label }, index) => ({
      kind: "depth" as const,
      id: levelId(index).toLowerCase(),
      name: label,
    })),
  ];
  const seen = new Set<string>();
  const add = (entry: OpenWebName) => {
    const key = canonicalJson(entry);
    if (!seen.has(key)) names.push(entry);
    seen.add(key);
  };
  const chapter = (track: { readonly id: string; readonly title: string }) =>
    add({ kind: "chapter", id: track.id, name: track.title });
  const topic = (node: { readonly id: string; readonly title: string }, track: string) =>
    add({ kind: "topic", id: node.id, name: node.title, chapter: track });

  if (scope.for === "sources") {
    const preview = scope.pending === true ? previewUpdate(rig) : undefined;
    const wanted =
      preview === undefined
        ? undefined
        : new Set(
            updateResearchScope(rig, preview).flatMap(({ nodes }) => nodes.map((node) => node.id)),
          );
    for (const { track, node } of lessonTopics((preview?.after ?? rig).curriculum)) {
      if (scope.chapters?.includes(track.id) === false || wanted?.has(node.id) === false) continue;
      chapter(track);
      topic(node, track.id);
    }
    return names;
  }
  const home = new Map<string, string>();
  for (const track of rig.curriculum?.tracks ?? []) {
    for (const node of track.nodes) home.set(node.id, track.id);
    if (track.retired) continue;
    chapter(track);
    for (const node of track.nodes) if (!node.retired) topic(node, track.id);
  }
  for (const change of rig.curriculum?.pendingChangeSet?.changes ?? []) {
    if (change.type === "add-track") {
      chapter(change.track);
      for (const node of change.track.nodes) {
        home.set(node.id, change.track.id);
        topic(node, change.track.id);
      }
    } else if (change.type === "add") {
      home.set(change.node.id, change.track);
      topic(change.node, change.track);
    } else if (change.type === "move") {
      home.set(change.id, change.toTrack);
    } else if (change.type === "rename") {
      const track = home.get(change.id);
      if (track === undefined) continue;
      home.set(change.newId, track);
      if (change.title !== undefined) topic({ id: change.newId, title: change.title }, track);
    }
  }
  return names;
}

/** The names left after the learner kept some private. A chapter takes its topics with it. */
export function sharedNames(
  names: readonly OpenWebName[],
  keepPrivate: readonly string[] = [],
): OpenWebName[] {
  const kept = new Set(keepPrivate);
  return names.filter(
    ({ id, chapter }) => !kept.has(id) && (chapter === undefined || !kept.has(chapter)),
  );
}

/** Stands for exactly these names, in any order. */
export function openWebNamesDigest(shared: readonly OpenWebName[]): Promise<string> {
  const entries = new Set(shared.map(({ kind, id, name }) => canonicalJson([kind, id, name])));
  return sha256(canonicalJson([...entries].sort()));
}

/** What a run's arguments say about the names the learner agreed to share. */
export interface NamesAgreement {
  readonly shareNames?: string | undefined;
  readonly keepPrivate?: string[] | undefined;
}

/** Whether a run may use the names it would need, for a course with private sources. */
export async function checkNames(
  rig: Rig,
  scope: OpenWebScope,
  { shareNames, keepPrivate }: NamesAgreement,
): Promise<{ readonly state: "agreed" | "missing" | "changed"; readonly digest: string }> {
  const digest = await openWebNamesDigest(sharedNames(openWebNames(rig, scope), keepPrivate));
  const state =
    !hasPrivateSources(rig) || shareNames === digest
      ? "agreed"
      : shareNames === undefined
        ? "missing"
        : "changed";
  return { state, digest };
}
