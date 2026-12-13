import { isMap, isScalar, parseDocument, stringify } from "yaml";

/** A Markdown file whose front matter cannot be edited. */
export class FrontMatterEditError extends Error {
  override readonly name = "FrontMatterEditError";
}

type FieldValue = string | number | boolean;

function scalarText(value: FieldValue): string {
  return stringify(value, { lineWidth: 0 }).trimEnd();
}

/**
 * Sets top-level scalar fields in a Markdown file's front matter (FEAT-004 `rig review`).
 * Existing values are replaced in place and new keys are appended, so comments, key order,
 * line endings and every other byte, including the whole body, stay as they were.
 */
export function setFrontMatterFields(
  text: string,
  fields: Readonly<Record<string, FieldValue>>,
): string {
  const bom = text.startsWith("﻿") ? "﻿" : "";
  const clean = text.slice(bom.length);
  const opening = /^---[ \t]*(\r?\n)/.exec(clean);
  if (opening === null) {
    throw new FrontMatterEditError("the file has no front matter");
  }
  const eol = opening[1] ?? "\n";
  const start = opening[0].length;
  const closing = /^---[ \t]*\r?$/m;
  const rest = clean.slice(start);
  const match = closing.exec(rest);
  if (match === null) {
    throw new FrontMatterEditError("the front matter has no closing `---`");
  }
  const end = start + match.index;
  let frontMatter = clean.slice(start, end);

  const doc = parseDocument(frontMatter);
  if (doc.errors.length > 0 || !(isMap(doc.contents) || doc.contents === null)) {
    throw new FrontMatterEditError("the front matter is not a YAML mapping");
  }
  const edits: { start: number; end: number; text: string }[] = [];
  const appended: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    const node = isMap(doc.contents) ? doc.contents.get(key, true) : undefined;
    if (node === undefined) {
      appended.push(`${key}: ${scalarText(value)}${eol}`);
      continue;
    }
    if (!isScalar(node) || !node.range) {
      throw new FrontMatterEditError(`\`${key}\` is not a plain value and cannot be set`);
    }
    edits.push({ start: node.range[0], end: node.range[1], text: scalarText(value) });
  }
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    frontMatter = `${frontMatter.slice(0, edit.start)}${edit.text}${frontMatter.slice(edit.end)}`;
  }
  if (appended.length > 0) {
    const lead = frontMatter === "" || frontMatter.endsWith("\n") ? "" : eol;
    frontMatter = `${frontMatter}${lead}${appended.join("")}`;
  }
  return `${bom}${clean.slice(0, start)}${frontMatter}${clean.slice(end)}`;
}
