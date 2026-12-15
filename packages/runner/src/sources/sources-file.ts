import type { SourceRecord } from "@learn-rig/contract";
import { isMap, isSeq, parseDocument, stringify } from "yaml";
import {
  appendToSeqEdit,
  applyEdits,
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
