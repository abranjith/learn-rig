import { pageDateSchema } from "@learn-rig/contract";
import type { Element, Nodes } from "hast";
import rehypeParse from "rehype-parse";
import { unified } from "unified";

/** What a page says about itself. Read from its metadata only, never from its text. */
export interface PageDetails {
  readonly title?: string;
  /** The day it was published, such as `2024-05-01`. */
  readonly published?: string;
}

/** `<meta>` names, properties and itemprops that state the day of publication, best first. */
const DATE_KEYS = [
  "article:published_time",
  "datepublished",
  "dcterms.issued",
  "dcterms.date",
  "dc.date.issued",
  "dc.date",
  "date",
];

function textOf(node: Nodes): string {
  if (node.type === "text") {
    return node.value;
  }
  return "children" in node ? node.children.map((child) => textOf(child)).join("") : "";
}

function elements(node: Nodes, visit: (element: Element) => void): void {
  if (node.type === "element") {
    visit(node);
  }
  if ("children" in node) {
    for (const child of node.children) {
      elements(child, visit);
    }
  }
}

/** The day of an ISO date or timestamp, or undefined when the value is anything else. */
function dayOf(value: unknown): string | undefined {
  const day = typeof value === "string" ? value.trim().match(/^\d{4}-\d{2}-\d{2}/)?.[0] : undefined;
  return day !== undefined && pageDateSchema.safeParse(day).success ? day : undefined;
}

/** `datePublished` of the first item in a JSON-LD block that has one. */
function linkedDate(text: string): string | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  const graph = (data as { "@graph"?: unknown } | null)?.["@graph"];
  const items = Array.isArray(data) ? data : Array.isArray(graph) ? graph : [data];
  for (const item of items) {
    const day = dayOf((item as { datePublished?: unknown } | null)?.datePublished);
    if (day !== undefined) {
      return day;
    }
  }
  return undefined;
}

/** The title and the publication day an HTML page states about itself. */
export function pageDetails(html: string): PageDetails {
  let title: string | undefined;
  let linked: string | undefined;
  const dates = new Map<string, string>();
  elements(unified().use(rehypeParse).parse(html), (element) => {
    const props = element.properties;
    if (element.tagName === "title") {
      title ??= textOf(element).replace(/\s+/gu, " ").trim();
    } else if (element.tagName === "meta") {
      const day = dayOf(props.content);
      for (const key of [props.property, props.name, props.itemProp].flat()) {
        if (day !== undefined && typeof key === "string" && !dates.has(key.toLowerCase())) {
          dates.set(key.toLowerCase(), day);
        }
      }
    } else if (element.tagName === "script" && props.type === "application/ld+json") {
      linked ??= linkedDate(textOf(element));
    }
  });
  const stated = DATE_KEYS.map((key) => dates.get(key)).find((day) => day !== undefined);
  const published = stated ?? linked;
  return {
    ...(title === undefined || title === "" ? {} : { title }),
    ...(published === undefined ? {} : { published }),
  };
}
