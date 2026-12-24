import { type Document, isMap, isSeq, parseDocument, type YAMLMap, type YAMLSeq } from "yaml";

/** Edits of a YAML file that keep the learner's comments, quoting, byte order mark and line ends. */
export function editYaml(file: string, text: string, change: (doc: Document) => void): string {
  const doc: Document = parseDocument(text);
  if (doc.errors.length > 0) {
    throw new Error(`${file} is not valid YAML`);
  }
  change(doc);
  const out = doc.toString({ lineWidth: 0, flowCollectionPadding: false });
  const lines = text.includes("\r\n") ? out.replace(/\r?\n/g, "\r\n") : out;
  return text.startsWith("\uFEFF") && !lines.startsWith("\uFEFF") ? `\uFEFF${lines}` : lines;
}

/** The top mapping of a document; an empty file gets one. */
export function rootOf(doc: Document, file: string): YAMLMap {
  if (doc.contents === null) {
    doc.contents = doc.createNode({}) as never;
  }
  if (!isMap(doc.contents)) {
    throw new Error(`${file} is not a YAML mapping`);
  }
  return doc.contents as YAMLMap;
}

/** Adds values at the end of the list at `path`, creating the list when it is missing. */
export function appendValues(
  doc: Document,
  map: YAMLMap,
  path: readonly string[],
  values: readonly unknown[],
  options: { readonly flow?: boolean } = {},
): void {
  const existing = map.getIn(path, true);
  if (isSeq(existing)) {
    if (existing.items.length === 0 && options.flow !== true) existing.flow = false;
    for (const value of values) existing.add(value);
    return;
  }
  const seq = doc.createNode([]) as YAMLSeq;
  seq.flow = options.flow === true;
  for (const value of values) seq.add(value);
  map.setIn(path, seq);
}
