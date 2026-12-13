import { normalizeText, sha256 } from "@learn-rig/contract";
import type { Element, Nodes, Root } from "hast";
import { toText } from "hast-util-to-text";
import rehypeParse from "rehype-parse";
import { unified } from "unified";

/**
 * How the runner turns a source into the text it hashes (FEAT-004 D5). The version is logged
 * with every recorded source, so a later change to these rules can tell old hashes apart.
 */
export const SOURCE_NORMALIZATION_VERSION = 1;

/**
 * Text normalization for source hashing: the contract's `normalizeText`, then whitespace runs
 * inside a line collapsed to one space (and trimmed), and runs of blank lines collapsed to one.
 */
export function normalizeSourceText(text: string): string {
  const lines = normalizeText(text)
    .split("\n")
    .map((line) => line.replace(/\s+/gu, " ").trim());
  const out: string[] = [];
  for (const line of lines) {
    if (line === "" && (out.length === 0 || out.at(-1) === "")) {
      continue;
    }
    out.push(line);
  }
  return normalizeText(out.join("\n"));
}

/** `sha256:<hex>` of a source's normalized text. */
export function hashSourceText(text: string): Promise<string> {
  return sha256(normalizeSourceText(text));
}

/** Elements that are page chrome or not text, removed before extracting a page's text. */
const DROPPED_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "iframe",
  "nav",
  "header",
  "footer",
  "aside",
  "form",
]);
const DROPPED_ROLES = new Set(["navigation", "banner", "contentinfo", "search"]);

function words(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(String);
  }
  return typeof value === "string" ? value.split(/\s+/) : [];
}

function isDropped(element: Element): boolean {
  const props = element.properties;
  return (
    DROPPED_TAGS.has(element.tagName) ||
    props.hidden === true ||
    props.hidden === "" ||
    String(props.ariaHidden) === "true" ||
    words(props.role).some((role) => DROPPED_ROLES.has(role))
  );
}

function prune<T extends Root | Element>(node: T): T {
  node.children = node.children.filter(
    (child) => child.type !== "comment" && !(child.type === "element" && isDropped(child)),
  ) as T["children"];
  for (const child of node.children) {
    if (child.type === "element") {
      prune(child);
    }
  }
  return node;
}

function find(node: Nodes, tagName: string): Element | undefined {
  if (node.type === "element" && node.tagName === tagName) {
    return node;
  }
  if ("children" in node) {
    for (const child of node.children) {
      const found = find(child, tagName);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}

/**
 * The readable text of an HTML page: chrome (navigation, header, footer, scripts, hidden parts)
 * is removed, then the text of `<main>`, else `<article>`, else `<body>`, is taken.
 */
export function htmlToText(html: string): string {
  const tree = prune(unified().use(rehypeParse).parse(html));
  const content = find(tree, "main") ?? find(tree, "article") ?? find(tree, "body") ?? tree;
  return toText(content);
}
