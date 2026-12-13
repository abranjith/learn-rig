import type { SourceRecord } from "@learn-rig/contract";
import { isMap, parseDocument, stringify } from "yaml";
import { appendToSeqEdit, applyEdits } from "../ids/yaml-text.js";

/**
 * Appends completed records to a node's `sources.yaml`, keeping the existing text byte for
 * byte when it can (a block list of records); otherwise the file is rewritten. Records are
 * only ever added: a record id that already exists stays, and the gate reports the duplicate.
 */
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
  const doc = parseDocument(previous);
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    return stringify({ records: plain }, { lineWidth: 0 });
  }
  const seq = doc.get("records", true);
  const edit = seq === undefined ? undefined : appendToSeqEdit(previous, seq as never, plain);
  if (edit !== undefined) {
    return applyEdits(previous, [edit]);
  }
  const existing = doc.toJS() as { records?: unknown };
  doc.set("records", [...(Array.isArray(existing.records) ? existing.records : []), ...plain]);
  return doc.toString({ lineWidth: 0 });
}
