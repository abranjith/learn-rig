import type { Nodes, Parent, Root, RootContent } from "mdast";
import { toString as mdastToString } from "mdast-util-to-string";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { SKIP, visit } from "unist-util-visit";
import type { z } from "zod";
import { type Diagnostic, error, warning } from "../diagnostics.js";

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkDirective);

/** Parses Markdown with GFM and directives (the same plugins the shell's renderer uses). */
export function parseMarkdown(text: string): Root {
  return processor.parse(text);
}

export interface SplitFile {
  /** Front matter text, or undefined when the file has none. */
  readonly frontMatter: string | undefined;
  /** True when a front matter block was opened but never closed. */
  readonly unterminated: boolean;
  /** Everything after the front matter. */
  readonly body: string;
  /** Lines before the body (so body line N is file line N + offset). */
  readonly bodyLineOffset: number;
}

/** Front matter starts on file line 2 (after the opening `---`). */
export const FRONT_MATTER_LINE_OFFSET = 1;

/** Splits a leading `---` … `---` YAML block from a Markdown file. */
export function splitFrontMatter(text: string): SplitFile {
  const clean = text.replace(/^﻿/, "");
  if (!/^---[ \t]*(?:\r?\n|$)/.test(clean)) {
    return { frontMatter: undefined, unterminated: false, body: clean, bodyLineOffset: 0 };
  }
  const start = clean.indexOf("\n") + 1;
  if (start === 0) {
    return { frontMatter: undefined, unterminated: true, body: "", bodyLineOffset: 1 };
  }
  let pos = start;
  let line = 1;
  while (pos <= clean.length) {
    const newline = clean.indexOf("\n", pos);
    const end = newline === -1 ? clean.length : newline;
    line += 1;
    if (/^---[ \t]*$/.test(clean.slice(pos, end).replace(/\r$/, ""))) {
      return {
        frontMatter: clean.slice(start, pos),
        unterminated: false,
        body: newline === -1 ? "" : clean.slice(newline + 1),
        bodyLineOffset: line,
      };
    }
    if (newline === -1) {
      break;
    }
    pos = newline + 1;
  }
  return { frontMatter: undefined, unterminated: true, body: clean, bodyLineOffset: 0 };
}

/** State shared while turning one file's Markdown tree into typed blocks. */
export interface MarkdownContext {
  readonly file: string;
  /** The parsed text (the body), used to restore inline text that looked like a directive. */
  readonly source: string;
  readonly lineOffset: number;
  readonly diagnostics: Diagnostic[];
}

/** A link found in the content, for the link gate. */
export interface LinkRef {
  readonly url: string;
  readonly line: number | undefined;
}

export function lineOf(node: Nodes, ctx: MarkdownContext): number | undefined {
  const line = node.position?.start.line;
  return line === undefined ? undefined : line + ctx.lineOffset;
}

/** Plain text of a node (labels, table cells). */
export function textOf(node: Nodes): string {
  return mdastToString(node).trim();
}

/**
 * Cleans a tree in place and collects its links:
 * - text directives (prose such as `10:30` parses as one) become literal text again; a warning
 *   is given only when it looks deliberate (it has a `[label]` or `{attributes}`);
 * - raw HTML and images are errors (plan §6; Contract v1 has no image kind).
 */
export function sanitizeTree(root: Root, ctx: MarkdownContext): LinkRef[] {
  const links: LinkRef[] = [];
  const htmlLines = new Set<number | undefined>();
  visit(root, (node, index, parent) => {
    if (node.type === "textDirective" && parent !== undefined && index !== undefined) {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      const literal =
        start !== undefined && end !== undefined ? ctx.source.slice(start, end) : `:${node.name}`;
      const deliberate = node.children.length > 0 || Object.keys(node.attributes ?? {}).length > 0;
      if (deliberate) {
        ctx.diagnostics.push(
          warning(
            "kind.unknown.inline",
            ctx.file,
            `:${node.name}`,
            `unknown inline directive \`:${node.name}\`; it is shown as plain text`,
            lineOf(node, ctx),
          ),
        );
      }
      const replacement: RootContent = { type: "text", value: literal };
      if (node.position) {
        replacement.position = node.position;
      }
      (parent as Parent).children[index] = replacement;
      return SKIP;
    }
    if (node.type === "html") {
      // `<b>x</b>` is two html nodes on one line: report the line once.
      const line = lineOf(node, ctx);
      if (htmlLines.has(line)) {
        return undefined;
      }
      htmlLines.add(line);
      ctx.diagnostics.push(
        error("content.html", ctx.file, "html", "raw HTML is not allowed in rig content", line),
      );
    } else if (node.type === "image" || node.type === "imageReference") {
      ctx.diagnostics.push(
        error(
          "content.image",
          ctx.file,
          "image",
          "images are not part of Rig Contract v1",
          lineOf(node, ctx),
        ),
      );
    } else if (node.type === "link" || node.type === "definition") {
      links.push({ url: node.url, line: lineOf(node, ctx) });
    }
    return undefined;
  });
  return links;
}

/** A directive's attributes as plain strings (null and undefined values dropped). */
export function attributesOf(node: {
  attributes?: Record<string, string | null | undefined> | null | undefined;
}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(node.attributes ?? {})) {
    if (typeof value === "string") {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Validates attributes against a kind's schema. Problems become `kind.attributes` errors.
 * Returns the parsed attributes, or the raw ones when invalid (so later checks still run).
 */
export function checkAttributes(
  schema: z.ZodType,
  attributes: Record<string, string>,
  ctx: MarkdownContext,
  field: string,
  line: number | undefined,
): void {
  const result = schema.safeParse(attributes);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const key =
        issue.code === "unrecognized_keys"
          ? issue.keys.join(", ")
          : issue.path.map(String).join(".");
      const message =
        issue.code === "unrecognized_keys"
          ? `unknown attribute \`${key}\``
          : `${key}: ${issue.message}`;
      ctx.diagnostics.push(error("kind.attributes", ctx.file, field, message, line));
    }
  }
}

/** Splits a `cite` attribute into source ids. */
export function citeList(value: string | undefined): string[] {
  return value === undefined ? [] : value.split(/\s+/).filter((id) => id !== "");
}

/** A token counts as a word only if it has a letter or digit (a lone `.` or `-` does not). */
const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Counts words in a tree: text and inline code, excluding code blocks (and so Mermaid). */
export function countWords(node: Nodes): number {
  let count = 0;
  visit(node, (child) => {
    if (child.type === "code") {
      return SKIP;
    }
    if (child.type === "text" || child.type === "inlineCode") {
      count += child.value.split(/\s+/u).filter((word) => WORD_CHAR.test(word)).length;
    }
    return undefined;
  });
  return count;
}
