import { isMap, isScalar, isSeq, type Node, stringify } from "yaml";

/**
 * Small text edits on YAML files, located through the parser's node ranges. The runner edits
 * rig files this way instead of re-serializing them, so everything it does not touch stays
 * byte-identical (comments, flow styles, line wrapping, quoting).
 */

export interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** Applies non-overlapping edits (in any order). */
export function applyEdits(text: string, edits: readonly TextEdit[]): string {
  let out = text;
  for (const edit of [...edits].sort((a, b) => b.start - a.start || b.end - a.end)) {
    out = `${out.slice(0, edit.start)}${edit.text}${out.slice(edit.end)}`;
  }
  return out;
}

/** The 0-based column of a position. */
export function columnOf(text: string, position: number): number {
  return position - (text.lastIndexOf("\n", position - 1) + 1);
}

/** The position just after the end of the line holding `position`. */
export function endOfLine(text: string, position: number): number {
  const newline = text.indexOf("\n", position);
  return newline === -1 ? text.length : newline + 1;
}

/** An edit replacing a scalar's value with a plain-safe string (such as a content id). */
export function replaceScalar(node: unknown, value: string): TextEdit | undefined {
  if (!isScalar(node) || node.range === undefined || node.range === null) {
    return undefined;
  }
  return { start: node.range[0], end: node.range[1], text: value };
}

/** Edits renaming every scalar (or scalar in a sequence) found in `map`. */
export function renameEdits(node: unknown, map: ReadonlyMap<string, string>): TextEdit[] {
  if (map.size === 0) {
    return [];
  }
  if (isScalar(node) && typeof node.value === "string") {
    const next = map.get(node.value);
    const edit = next === undefined ? undefined : replaceScalar(node, next);
    return edit === undefined ? [] : [edit];
  }
  if (isSeq(node)) {
    return node.items.flatMap((item) => renameEdits(item, map));
  }
  return [];
}

/**
 * An edit adding `key: value` to a block mapping, on its own line after the mapping's first
 * pair, at the indentation of the mapping's keys. Undefined for a flow mapping.
 */
export function insertPairEdit(
  text: string,
  map: Node,
  key: string,
  value: string,
): TextEdit | undefined {
  if (!isMap(map) || map.flow === true || map.items.length === 0) {
    return undefined;
  }
  const first = map.items[0];
  const firstKey = first?.key;
  if (!isScalar(firstKey) || !firstKey.range) {
    return undefined;
  }
  const indent = " ".repeat(columnOf(text, firstKey.range[0]));
  const valueNode = first?.value;
  const after = isScalar(valueNode) && valueNode.range ? valueNode.range[1] : firstKey.range[1];
  if (!isScalar(valueNode)) {
    return undefined;
  }
  const at = endOfLine(text, after);
  const lead = at === text.length && !text.endsWith("\n") ? "\n" : "";
  return { start: at, end: at, text: `${lead}${indent}${key}: ${value}\n` };
}

/**
 * An edit appending items to a block sequence, at the indentation of its existing items.
 * Undefined when the sequence is empty or flow-styled (the caller rewrites the file then).
 */
export function appendToSeqEdit(
  text: string,
  seq: Node,
  items: readonly unknown[],
): TextEdit | undefined {
  if (!isSeq(seq) || seq.flow === true || seq.items.length === 0 || !seq.range) {
    return undefined;
  }
  const indent = " ".repeat(columnOf(text, seq.range[0]));
  const block = stringify(items, { lineWidth: 0 })
    .split("\n")
    .map((line) => (line === "" ? line : `${indent}${line}`))
    .join("\n");
  const last = seq.items[seq.items.length - 1] as Node | undefined;
  const end = last?.range ? last.range[1] : seq.range[1];
  const at = endOfLine(text, Math.max(end - 1, 0));
  const lead = at === text.length && !text.endsWith("\n") ? "\n" : "";
  return { start: at, end: at, text: `${lead}${block}` };
}
