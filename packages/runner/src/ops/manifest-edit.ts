import { isMap, isSeq, parseDocument, stringify } from "yaml";
import { appendToSeqEdit, applyEdits } from "../ids/yaml-text.js";

/**
 * Appends items to a top-level list of a YAML file (such as `rig.yaml` `bridges`) with a text
 * edit, so every other byte (comments, flow styles, quoting) stays as it was. A missing key is
 * added at the end of the file; an empty or flow-style list is rewritten as a block list.
 * Throws when the file is not a YAML mapping or the key holds something other than a list.
 */
export function appendToTopLevelList(text: string, key: string, items: readonly unknown[]): string {
  if (items.length === 0) {
    return text;
  }
  const doc = parseDocument(text);
  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    throw new Error("the file is not a YAML mapping");
  }
  const node = doc.contents.get(key, true);
  const block = (indent: string) =>
    stringify(items, { lineWidth: 0 })
      .split("\n")
      .map((line) => (line === "" ? line : `${indent}${line}`))
      .join("\n");
  if (node === undefined || node === null) {
    const lead = text === "" || text.endsWith("\n") ? "" : "\n";
    return `${text}${lead}${key}:\n${block("  ")}`;
  }
  if (!isSeq(node)) {
    throw new Error(`\`${key}\` is not a list`);
  }
  const edit = appendToSeqEdit(text, node, items);
  if (edit !== undefined) {
    return applyEdits(text, [edit]);
  }
  // An empty or flow-style list: replace its value with a block list of old and new items.
  if (!node.range) {
    throw new Error(`\`${key}\` cannot be edited`);
  }
  const existing = node.toJSON() as unknown[];
  const replaced = `\n${stringify([...existing, ...items], { lineWidth: 0 })
    .split("\n")
    .map((line) => (line === "" ? line : `  ${line}`))
    .join("\n")}`.replace(/\n$/, "");
  return applyEdits(text, [{ start: node.range[0], end: node.range[1], text: replaced }]).replace(
    new RegExp(`^(${key}):[ \\t]+\\n`, "m"),
    "$1:\n",
  );
}
