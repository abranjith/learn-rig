import {
  CURRICULUM_FILE,
  canonicalJson,
  editYaml,
  type PhaseDef,
  RESEARCH_FILE,
  RIG_MANIFEST_FILE,
  type Rig,
  rootOf,
  sourcesPath,
} from "@learn-rig/contract";
import {
  type Document,
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseDocument,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";
import { replaceRequests } from "../author/site-requests.js";
import { applyEdits } from "../ids/yaml-text.js";
import { setPlannedSources } from "../sources/sources-file.js";

/**
 * Turns a changed plan into the files to write (FEAT-025). Existing YAML nodes are moved, never
 * written anew, so the learner's comments and quoting stay with them. A file that doesn't change
 * isn't in the result.
 */

const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);

/** Replaces the value of `contract` and keeps every other byte, also a comment behind it. */
export function setContractRange(text: string, range: string): string {
  const doc = parseDocument(text);
  const node = isMap(doc.contents) ? doc.contents.get("contract", true) : undefined;
  if (doc.errors.length > 0 || !isScalar(node) || !node.range) {
    throw new Error("rig.yaml has no `contract` range to change");
  }
  // A range such as `>=1.3.0` would mean something else to YAML without quotes.
  const value = /^[\^~\d][\w.-]*$/.test(range) ? range : JSON.stringify(range);
  return applyEdits(text, [{ start: node.range[0], end: node.range[1], text: value }]);
}

/** Sets a list of plain values. Values that were there keep their node, with its comment. */
function setValues(
  doc: Document,
  map: YAMLMap,
  path: readonly string[],
  values: readonly string[] | undefined,
): void {
  if (values === undefined) {
    map.deleteIn(path);
    return;
  }
  const seq = map.getIn(path, true);
  if (!isSeq(seq)) {
    map.setIn(path, doc.createNode(values, { flow: values.length === 0 || path.length > 1 }));
    return;
  }
  const items = new Map(seq.items.map((item) => [isScalar(item) ? item.value : item, item]));
  seq.items = values.map((value) => items.get(value) ?? doc.createNode(value));
  if (values.length === 0) seq.flow = true;
}

const idOf = (item: unknown) => (isMap(item) ? item.get("id") : undefined);

/** Puts the items of a list in the order of `ids`; blank lines between items stay in place. */
function arrange(
  seq: YAMLSeq,
  ids: readonly string[],
  create: (id: string) => unknown = (id) => {
    throw new Error(`there is no item ${id} to move`);
  },
): void {
  const items = new Map(seq.items.map((item) => [idOf(item), item]));
  const order = seq.items.map(idOf);
  if (same(order, ids)) return;
  const moved = same([...order].sort(), [...ids].sort());
  const blank = seq.items.map((item) => isNode(item) && item.spaceBefore === true);
  seq.items = ids.map((id) => items.get(id) ?? create(id));
  if (moved) {
    for (const [index, item] of seq.items.entries()) {
      if (isNode(item)) item.spaceBefore = blank[index] === true;
    }
  }
}

function listIn(map: unknown, key: string, file: string): YAMLSeq {
  const seq = isMap(map) ? map.get(key, true) : undefined;
  if (!isSeq(seq)) {
    throw new Error(`${file} has no list \`${key}\` to change`);
  }
  return seq;
}

function writeParts(doc: Document, root: YAMLMap, before: Rig, parts: readonly PhaseDef[]): void {
  const seq = listIn(root, "phases", RIG_MANIFEST_FILE);
  const old = new Map(before.manifest.phases.map((part) => [part.id, part]));
  const added = new Map(parts.map((part) => [part.id, part]));
  arrange(
    seq,
    parts.map(({ id }) => id),
    (id) => {
      const node = doc.createNode(added.get(id)) as YAMLMap;
      const args = node.get("args", true);
      if (isMap(args)) args.flow = true;
      return node;
    },
  );
  for (const [index, part] of parts.entries()) {
    const was = old.get(part.id);
    const item = seq.items[index];
    if (was !== undefined && isMap(item) && !same(was.args.tracks, part.args.tracks)) {
      setValues(doc, item, ["args", "tracks"], part.args.tracks);
    }
  }
}

function manifestText(rig: Rig, next: Rig, text: string): string {
  const [was, now] = [rig.manifest, next.manifest];
  const domains = !same(was.sourcePolicy.web.domains, now.sourcePolicy.web.domains);
  const starts = !same(was.startPages, now.startPages);
  const parts = !same(was.phases, now.phases);
  const edited =
    domains || starts || parts
      ? editYaml(RIG_MANIFEST_FILE, text, (doc) => {
          const root = rootOf(doc, RIG_MANIFEST_FILE);
          if (domains) {
            setValues(doc, root, ["sourcePolicy", "web", "domains"], now.sourcePolicy.web.domains);
          }
          if (starts) setValues(doc, root, ["startPages"], now.startPages);
          if (parts) writeParts(doc, root, rig, now.phases);
        })
      : text;
  return was.contract === now.contract ? edited : setContractRange(edited, now.contract);
}

/** Sets a list of objects. Entries that stay the same keep their YAML, with its comments. */
function setEntries(
  doc: Document,
  map: YAMLMap,
  key: string,
  was: readonly unknown[],
  now: readonly unknown[],
): void {
  const seq = map.get(key, true);
  const items = new Map(
    isSeq(seq) ? seq.items.map((item, index) => [canonicalJson(was[index] ?? null), item]) : [],
  );
  const list = isSeq(seq) ? seq : (doc.createNode([]) as YAMLSeq);
  list.items = now.map((entry) => items.get(canonicalJson(entry)) ?? doc.createNode(plain(entry)));
  list.flow = now.length === 0;
  if (!isSeq(seq)) map.set(key, list);
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/** Writes the changes that wait for approval, or takes them out. */
function writeUpdate(doc: Document, root: YAMLMap, before: Rig, next: Rig): void {
  const was = before.curriculum?.pendingChangeSet;
  const now = next.curriculum?.pendingChangeSet;
  const map = root.get("pendingChangeSet", true);
  if (now === undefined) {
    root.delete("pendingChangeSet");
    return;
  }
  if (was === undefined || !isMap(map)) {
    root.set("pendingChangeSet", doc.createNode(plain(now)));
    return;
  }
  if (was.note !== now.note) map.set("note", now.note);
  if (!same(was.changes, now.changes)) setEntries(doc, map, "changes", was.changes, now.changes);
  if (!same(was.sources, now.sources)) {
    if (now.sources === undefined) map.delete("sources");
    else setEntries(doc, map, "sources", was.sources ?? [], now.sources);
  }
  if (!same(was.sites, now.sites)) setValues(doc, map, ["sites"], now.sites);
}

function curriculumText(rig: Rig, next: Rig, text: string): string {
  const waiting = !same(rig.curriculum?.pendingChangeSet, next.curriculum?.pendingChangeSet);
  const outline = !same(rig.curriculum?.tracks, next.curriculum?.tracks);
  if (!waiting && !outline) {
    return text;
  }
  const requires = new Map(
    rig.curriculum?.tracks.flatMap(({ nodes }) => nodes.map((node) => [node.id, node.requires])),
  );
  return editYaml(CURRICULUM_FILE, text, (doc) => {
    if (waiting) writeUpdate(doc, rootOf(doc, CURRICULUM_FILE), rig, next);
    if (!outline) return;
    const chapters = next.curriculum?.tracks ?? [];
    const seq = listIn(doc.contents, "tracks", CURRICULUM_FILE);
    arrange(
      seq,
      chapters.map(({ id }) => id),
    );
    for (const [index, chapter] of chapters.entries()) {
      const nodes = listIn(seq.items[index], "nodes", CURRICULUM_FILE);
      arrange(
        nodes,
        chapter.nodes.map(({ id }) => id),
      );
      for (const [at, node] of chapter.nodes.entries()) {
        const item = nodes.items[at];
        if (isMap(item) && !same(requires.get(node.id), node.requires)) {
          const left = node.requires.length === 0 ? undefined : node.requires;
          setValues(doc, item, ["requires"], left);
        }
      }
    }
  });
}

function researchText(rig: Rig, next: Rig, text: string | undefined): string | undefined {
  const avoid = next.research?.avoid ?? [];
  if (same(rig.research?.avoid ?? [], avoid)) {
    return text;
  }
  return editYaml(RESEARCH_FILE, text ?? "", (doc) => {
    setValues(doc, rootOf(doc, RESEARCH_FILE), ["avoid"], avoid.length === 0 ? undefined : avoid);
  });
}

function sourcesText(rig: Rig, next: Rig, topic: string, text: string | undefined) {
  const was = rig.content.get(topic);
  const now = next.content.get(topic);
  if (was === now || now === undefined) {
    return text;
  }
  const kept = new Set(now.sources.map(({ id }) => id));
  const gone = (was?.sources ?? []).some(({ id }) => !kept.has(id));
  const trimmed =
    text === undefined || !gone
      ? text
      : editYaml(sourcesPath(topic), text, (doc) => {
          const seq = listIn(doc.contents, "records", sourcesPath(topic));
          seq.items = seq.items.filter((item) => kept.has(idOf(item) as string));
          if (seq.items.length === 0) seq.flow = true;
        });
  const planned = same(was?.planned ?? [], now.planned)
    ? trimmed
    : setPlannedSources(trimmed, now.planned);
  if (same(was?.requests ?? [], now.requests)) return planned;
  const requests = now.requests.map(({ file: _file, index: _index, ...request }) => request);
  const depths = [...(was?.requests ?? []), ...requests].map(({ depth }) => depth);
  return replaceRequests(planned, depths, requests);
}

/** The writes that turn the committed course `rig` into `next`; null deletes a file. */
export async function planWrites(
  rig: Rig,
  next: Rig,
  readHead: (path: string) => Promise<string | undefined>,
): Promise<Record<string, string | null>> {
  const writes: Record<string, string | null> = {};
  const edit = async (
    path: string,
    change: (text: string | undefined) => string | undefined,
  ): Promise<void> => {
    const text = await readHead(path);
    const after = change(text);
    if (after !== undefined && after !== text) writes[path] = after;
  };
  const need = (path: string, text: string | undefined): string => {
    if (text === undefined) throw new Error(`${path} is missing at HEAD`);
    return text;
  };
  if (!same(rig.manifest, next.manifest)) {
    await edit(RIG_MANIFEST_FILE, (t) => manifestText(rig, next, need(RIG_MANIFEST_FILE, t)));
  }
  if (!same(rig.curriculum, next.curriculum)) {
    await edit(CURRICULUM_FILE, (t) => curriculumText(rig, next, need(CURRICULUM_FILE, t)));
  }
  if (!same(rig.research, next.research)) {
    await edit(RESEARCH_FILE, (t) => researchText(rig, next, t));
  }
  for (const topic of next.content.keys()) {
    if (rig.content.get(topic) !== next.content.get(topic)) {
      await edit(sourcesPath(topic), (t) => sourcesText(rig, next, topic, t));
    }
  }
  const files = new Set(next.files);
  for (const file of rig.files) {
    if (!files.has(file)) writes[file] = null;
  }
  return writes;
}
