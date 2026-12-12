import type { Root, RootContent } from "mdast";
import type { ContainerDirective } from "mdast-util-directive";
import { z } from "zod";
import { error } from "../diagnostics.js";
import { contentIdSchema } from "../ids.js";
import { citeAttributeSchema } from "../kinds/block-kinds.js";
import { reportDirective } from "./layer.js";
import {
  attributesOf,
  checkAttributes,
  citeList,
  type LinkRef,
  lineOf,
  type MarkdownContext,
  sanitizeTree,
  textOf,
} from "./parse.js";

export const mapRowAttributesSchema = z.strictObject({
  id: contentIdSchema.optional(),
  from: z.string().min(1).max(200).optional(),
  to: z.string().min(1).max(200).optional(),
  cite: citeAttributeSchema.optional(),
});

export interface MappingRow {
  readonly id: string | undefined;
  readonly from: string | undefined;
  readonly to: string | undefined;
  readonly note: string;
  readonly cite: readonly string[];
  readonly line: number | undefined;
}

export interface OverlaySection {
  readonly text: string;
  readonly line: number | undefined;
}

/** The typed body of a bridge overlay entry. */
export interface OverlayBody {
  readonly mappings: readonly {
    readonly rows: readonly MappingRow[];
    readonly line: number | undefined;
  }[];
  readonly falseFriends: readonly OverlaySection[];
  readonly breaks: readonly OverlaySection[];
  readonly links: readonly LinkRef[];
}

function contentOf(node: ContainerDirective): RootContent[] {
  return node.children.filter(
    (child) => !(child.type === "paragraph" && child.data?.directiveLabel === true),
  ) as RootContent[];
}

function proseSection(
  node: ContainerDirective,
  name: string,
  ctx: MarkdownContext,
): OverlaySection {
  for (const child of contentOf(node)) {
    if (child.type === "containerDirective" || child.type === "leafDirective") {
      reportDirective(child, `inside \`${name}\``, ctx, name, "bridge.body.unexpected");
    }
  }
  return {
    text: contentOf(node)
      .map((child) => textOf(child))
      .join("\n")
      .trim(),
    line: lineOf(node, ctx),
  };
}

/** Turns a parsed overlay body into typed sections, adding parse diagnostics to `ctx`. */
export function buildOverlayBody(root: Root, ctx: MarkdownContext): OverlayBody {
  const links = sanitizeTree(root, ctx);
  const mappings: { rows: MappingRow[]; line: number | undefined }[] = [];
  const falseFriends: OverlaySection[] = [];
  const breaks: OverlaySection[] = [];
  for (const node of root.children) {
    const line = lineOf(node, ctx);
    if (node.type === "containerDirective" && node.name === "mapping") {
      const rows: MappingRow[] = [];
      for (const child of contentOf(node)) {
        const childLine = lineOf(child, ctx);
        if (child.type === "leafDirective" && child.name === "map") {
          const attributes = attributesOf(child);
          const field =
            attributes.id === undefined
              ? `mapping.map[${rows.length}]`
              : `mapping.map#${attributes.id}`;
          checkAttributes(mapRowAttributesSchema, attributes, ctx, field, childLine);
          rows.push({
            id: attributes.id,
            from: attributes.from,
            to: attributes.to,
            note: textOf(child),
            cite: citeList(attributes.cite),
            line: childLine,
          });
        } else if (child.type === "containerDirective" || child.type === "leafDirective") {
          reportDirective(child, "inside `mapping`", ctx, "mapping", "bridge.body.unexpected");
        } else {
          ctx.diagnostics.push(
            error(
              "bridge.body.unexpected",
              ctx.file,
              "mapping",
              "`mapping` holds only `map` rows",
              childLine,
            ),
          );
        }
      }
      mappings.push({ rows, line });
    } else if (node.type === "containerDirective" && node.name === "false-friends") {
      falseFriends.push(proseSection(node, "false-friends", ctx));
    } else if (node.type === "containerDirective" && node.name === "breaks") {
      breaks.push(proseSection(node, "breaks", ctx));
    } else if (node.type === "containerDirective" || node.type === "leafDirective") {
      reportDirective(
        node,
        "at the top level of a bridge overlay",
        ctx,
        "(body)",
        "bridge.body.unexpected",
      );
    } else {
      ctx.diagnostics.push(
        error(
          "bridge.body.unexpected",
          ctx.file,
          "(body)",
          "a bridge overlay holds only `mapping`, `false-friends` and `breaks`",
          line,
        ),
      );
    }
  }
  return { mappings, falseFriends, breaks, links };
}
