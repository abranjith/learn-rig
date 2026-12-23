import { canonicalJson, type PlannedSource, type SourceRecord } from "@learn-rig/contract";
import { isMap, isScalar, isSeq, type Node, parseDocument, stringify } from "yaml";
import { toContentId, withSuffix } from "../ids/slug.js";
import {
  appendToSeqEdit,
  applyEdits,
  columnOf,
  endOfLine,
  matchYamlLineEndings,
  type TextEdit,
  updatePairEdit,
} from "../ids/yaml-text.js";

/** Appends completed records while preserving the existing YAML where possible. */
export function appendSourceRecords(
  previous: string | undefined,
  records: readonly SourceRecord[],
): string | undefined {
  if (records.length === 0) {
    return previous;
  }
  const plain = records.map((record) => JSON.parse(JSON.stringify(record)) as unknown);
  if (previous === undefined || previous.trim() === "") {
    return stringify({ records: plain }, { lineWidth: 0 });
  }
  const doc = parseDocument(previous, { keepSourceTokens: true });
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    return stringify({ records: plain }, { lineWidth: 0 });
  }
  const seq = doc.get("records", true);
  const edit = isSeq(seq) ? appendToSeqEdit(previous, seq, plain) : undefined;
  if (edit !== undefined) {
    return applyEdits(previous, [matchYamlLineEndings(previous, edit)]);
  }
  const existing = doc.toJS() as { records?: unknown };
  doc.set("records", [...(Array.isArray(existing.records) ? existing.records : []), ...plain]);
  return doc.toString({ lineWidth: 0 });
}

/** Replaces stale records in place, then appends newly recorded sources. */
export function mergeSourceRecords(
  previous: string | undefined,
  records: readonly SourceRecord[],
  replace: ReadonlySet<string> = new Set(),
): string | undefined {
  if (previous === undefined || replace.size === 0 || records.length === 0) {
    return appendSourceRecords(previous, records);
  }
  const doc = parseDocument(previous, { keepSourceTokens: true });
  const seq = doc.get("records", true);
  if (!isSeq(seq)) return appendSourceRecords(previous, records);

  const replacements = new Map(
    records.filter(({ id }) => replace.has(id)).map((record) => [record.id, record]),
  );
  const used = new Set<string>();
  const edits: TextEdit[] = [];
  let exact = true;
  for (const node of seq.items) {
    if (!isMap(node)) continue;
    const id = node.get("id");
    const updated = typeof id === "string" ? replacements.get(id) : undefined;
    if (updated === undefined) continue;
    used.add(updated.id);
    for (const key of ["fetchedAt", "hash", "section"] as const) {
      const value = updated[key];
      if (node.get(key) === value) continue;
      const edit = updatePairEdit(
        previous,
        node,
        key,
        value === undefined ? undefined : JSON.stringify(value),
      );
      if (edit === undefined) exact = false;
      else edits.push(matchYamlLineEndings(previous, edit));
      if (value === undefined) node.delete(key);
      else node.set(key, value);
    }
  }
  const current = exact ? applyEdits(previous, edits) : doc.toString({ lineWidth: 0 });
  return appendSourceRecords(
    current,
    records.filter(({ id }) => !used.has(id)),
  );
}

/** The list as it is stored: a source has only the keys of the schema, in one order. */
function plannedFields(source: PlannedSource): PlannedSource {
  const { id, via, title, mediaType, why, openedAt, published, chars, bridge } = source;
  return {
    id,
    via,
    title,
    mediaType,
    why,
    openedAt,
    ...(published === undefined ? {} : { published }),
    chars,
    ...(bridge === undefined ? {} : { bridge }),
  };
}

/** Gives new planned sources ids from their titles that are free in their file. */
export function withPlannedIds(
  existing: readonly Pick<PlannedSource, "id">[],
  added: readonly Omit<PlannedSource, "id">[],
): PlannedSource[] {
  const used = new Set(existing.map(({ id }) => id));
  return added.map((source) => {
    const base = toContentId(source.title, "source");
    let id = base;
    for (let n = 2; used.has(id); n += 1) {
      id = withSuffix(base, n);
    }
    used.add(id);
    return { id, ...source };
  });
}

/**
 * Sets the planned sources of a `sources.yaml` (Rig Contract 1.3) and changes nothing else:
 * records, requests, comments outside the list and unknown keys stay as they are. An empty list
 * removes the key, because an empty one would still need the newer contract.
 */
export function setPlannedSources(
  text: string | undefined,
  planned: readonly PlannedSource[],
): string {
  const list = planned.map(plannedFields);
  if (text === undefined || text.trim() === "") {
    const fields = list.length === 0 ? { records: [] } : { records: [], planned: list };
    return stringify(fields, { lineWidth: 0 });
  }
  const doc = parseDocument(text, { keepSourceTokens: true });
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    throw new Error("sources.yaml is not a YAML mapping");
  }
  const before = doc.toJS() as Record<string, unknown>;
  const { planned: old, ...rest } = before;
  if (
    canonicalJson(old ?? []) === canonicalJson(list) &&
    (old === undefined) === (list.length === 0)
  ) {
    return text;
  }
  const wanted = canonicalJson(list.length === 0 ? rest : { ...rest, planned: list });
  const block = list.length === 0 ? "" : stringify({ planned: list }, { lineWidth: 0 });
  const pair = doc.contents.items.find(({ key }) => isScalar(key) && key.value === "planned");
  let edit: TextEdit | undefined;
  if (pair === undefined) {
    const lead = text.endsWith("\n") ? "" : "\n";
    edit = { start: text.length, end: text.length, text: `${lead}${block}` };
  } else if (isScalar(pair.key) && pair.key.range) {
    const start = pair.key.range[0];
    const last = isSeq(pair.value) ? pair.value.items.at(-1) : undefined;
    const range = isMap(last) || isScalar(last) ? last.range : (pair.value as Node | null)?.range;
    const end = endOfLine(text, Math.max((range?.[1] ?? pair.key.range[1]) - 1, 0));
    edit = columnOf(text, start) === 0 ? { start, end, text: block } : undefined;
  }
  if (edit !== undefined) {
    const next = applyEdits(text, [matchYamlLineEndings(text, edit)]);
    const parsed = parseDocument(next);
    if (parsed.errors.length === 0 && canonicalJson(parsed.toJS()) === wanted) {
      return next;
    }
  }
  if (list.length === 0) {
    doc.delete("planned");
  } else {
    doc.set("planned", list);
  }
  return doc.toString({ lineWidth: 0 });
}
