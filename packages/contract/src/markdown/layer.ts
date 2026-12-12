import type { Code, Nodes, Root, RootContent } from "mdast";
import type { ContainerDirective, LeafDirective } from "mdast-util-directive";
import { error } from "../diagnostics.js";
import {
  analogyKind,
  beatKind,
  calloutKind,
  cheatsheetRowAttributesSchema,
  compareKind,
  hunchKind,
} from "../kinds/block-kinds.js";
import {
  attributesOf,
  checkAttributes,
  citeList,
  countWords,
  type LinkRef,
  lineOf,
  type MarkdownContext,
  sanitizeTree,
  textOf,
} from "./parse.js";

/** A block inside a hunch, reveal, beat, callout or analogy. */
export type Block =
  | { readonly kind: "prose"; readonly node: RootContent; readonly line: number | undefined }
  | {
      readonly kind: "callout";
      readonly type: string | undefined;
      readonly blocks: readonly Block[];
      readonly line: number | undefined;
    }
  | {
      readonly kind: "compare";
      readonly columns: readonly string[];
      readonly rows: readonly (readonly string[])[];
      readonly line: number | undefined;
    }
  | { readonly kind: "diagram"; readonly code: string; readonly line: number | undefined }
  | {
      readonly kind: "analogy";
      readonly familiar: string | undefined;
      readonly concept: string | undefined;
      /** "Where it breaks": undefined when the `breaks` leaf is missing. */
      readonly breaks: string | undefined;
      readonly blocks: readonly Block[];
      readonly line: number | undefined;
    };

export interface Hunch {
  readonly prompt: readonly Block[];
  /** Undefined when the `reveal` container is missing. */
  readonly reveal: readonly Block[] | undefined;
  readonly line: number | undefined;
}

export interface Beat {
  readonly id: string | undefined;
  readonly cite: readonly string[];
  readonly blocks: readonly Block[];
  readonly line: number | undefined;
}

export interface CheatsheetRow {
  readonly id: string | undefined;
  readonly term: string | undefined;
  readonly text: string;
  readonly cite: readonly string[];
  readonly line: number | undefined;
}

export interface Cheatsheet {
  readonly rows: readonly CheatsheetRow[];
  readonly line: number | undefined;
}

export interface OutlineEntry {
  readonly kind: "hunch" | "beat" | "cheatsheet";
  readonly line: number | undefined;
}

/** The typed body of a layer file. Shape rules (counts, order) are checked by gates. */
export interface LayerBody {
  readonly hunches: readonly Hunch[];
  readonly beats: readonly Beat[];
  readonly cheatsheets: readonly Cheatsheet[];
  /** Top-level blocks in file order. */
  readonly outline: readonly OutlineEntry[];
  readonly links: readonly LinkRef[];
  /** Non-core kinds used, with the line of their first use. */
  readonly kindsUsed: ReadonlyMap<string, number | undefined>;
  readonly wordCount: number;
}

/** Directive names that belong to layers or overlays; anything else is an unknown kind. */
export const KNOWN_DIRECTIVES: ReadonlySet<string> = new Set([
  "hunch",
  "reveal",
  "beat",
  "callout",
  "compare",
  "analogy",
  "breaks",
  "cheatsheet",
  "row",
  "mapping",
  "map",
  "false-friends",
]);

/** Reports a directive used where it does not belong, or one no kind defines. */
export function reportDirective(
  node: ContainerDirective | LeafDirective,
  where: string,
  ctx: MarkdownContext,
  field: string,
  misplacedCode: string,
): void {
  if (KNOWN_DIRECTIVES.has(node.name)) {
    ctx.diagnostics.push(
      error(
        misplacedCode,
        ctx.file,
        field,
        `\`${node.name}\` is not allowed ${where}`,
        lineOf(node, ctx),
      ),
    );
  } else {
    ctx.diagnostics.push(
      error(
        "kind.unknown",
        ctx.file,
        field,
        `unknown kind \`${node.name}\`; new kinds are added only by reviewed code changes (write a kind proposal in proposals/)`,
        lineOf(node, ctx),
      ),
    );
  }
}

function isDirective(node: Nodes): node is ContainerDirective | LeafDirective {
  return node.type === "containerDirective" || node.type === "leafDirective";
}

/** Children of a container without its `[label]` paragraph. */
function contentOf(node: ContainerDirective): RootContent[] {
  return node.children.filter(
    (child) => !(child.type === "paragraph" && child.data?.directiveLabel === true),
  ) as RootContent[];
}

interface BlockOptions {
  /** Whether callout, compare, analogy and Mermaid diagrams may appear (only inside beats). */
  readonly rich: boolean;
  readonly where: string;
  readonly field: string;
}

function buildBlocks(
  nodes: readonly RootContent[],
  ctx: MarkdownContext,
  kinds: Map<string, number | undefined>,
  options: BlockOptions,
): Block[] {
  const blocks: Block[] = [];
  const use = (kind: string, line: number | undefined) => {
    if (!kinds.has(kind)) {
      kinds.set(kind, line);
    }
  };
  for (const node of nodes) {
    const line = lineOf(node, ctx);
    if (node.type === "containerDirective" && options.rich && node.name === "callout") {
      const attributes = attributesOf(node);
      checkAttributes(calloutKind.attributes, attributes, ctx, `${options.field}.callout`, line);
      use("callout", line);
      blocks.push({
        kind: "callout",
        type: attributes.type,
        blocks: buildBlocks(contentOf(node), ctx, kinds, {
          rich: false,
          where: "inside a callout",
          field: `${options.field}.callout`,
        }),
        line,
      });
    } else if (node.type === "containerDirective" && options.rich && node.name === "compare") {
      checkAttributes(
        compareKind.attributes,
        attributesOf(node),
        ctx,
        `${options.field}.compare`,
        line,
      );
      use("compare", line);
      blocks.push(buildCompare(node, ctx, `${options.field}.compare`));
    } else if (node.type === "containerDirective" && options.rich && node.name === "analogy") {
      use("analogy", line);
      blocks.push(buildAnalogy(node, ctx, kinds, `${options.field}.analogy`));
    } else if (isDirective(node)) {
      reportDirective(node, options.where, ctx, options.field, "block.misplaced");
    } else if (node.type === "code" && node.lang === "mermaid") {
      if (!options.rich) {
        ctx.diagnostics.push(
          error(
            "block.misplaced",
            ctx.file,
            options.field,
            `a Mermaid diagram is not allowed ${options.where}`,
            line,
          ),
        );
      }
      use("diagram", line);
      blocks.push(buildDiagram(node, ctx, `${options.field}.diagram`));
    } else {
      blocks.push({ kind: "prose", node, line });
    }
  }
  return blocks;
}

function buildDiagram(node: Code, ctx: MarkdownContext, field: string): Block {
  const line = lineOf(node, ctx);
  if (node.value.trim() === "") {
    ctx.diagnostics.push(
      error("diagram.empty", ctx.file, field, "the Mermaid diagram is empty", line),
    );
  }
  return { kind: "diagram", code: node.value, line };
}

function buildCompare(node: ContainerDirective, ctx: MarkdownContext, field: string): Block {
  const line = lineOf(node, ctx);
  const tables = contentOf(node).filter((child) => child.type === "table");
  const others = contentOf(node).filter((child) => child.type !== "table");
  const table = tables[0];
  if (tables.length !== 1 || others.length > 0 || table === undefined) {
    ctx.diagnostics.push(
      error(
        "compare.table",
        ctx.file,
        field,
        "a compare block must hold exactly one table and nothing else",
        line,
      ),
    );
  }
  const [header, ...body] = table?.children ?? [];
  const columns = header?.children.map((cell) => textOf(cell)) ?? [];
  const rows = body.map((row) => row.children.map((cell) => textOf(cell)));
  if (table !== undefined && (columns.length < 2 || rows.length < 1)) {
    ctx.diagnostics.push(
      error(
        "compare.table",
        ctx.file,
        field,
        "a comparison table needs at least 2 columns and 1 row",
        line,
      ),
    );
  }
  return { kind: "compare", columns, rows, line };
}

function buildAnalogy(
  node: ContainerDirective,
  ctx: MarkdownContext,
  kinds: Map<string, number | undefined>,
  field: string,
): Block {
  const line = lineOf(node, ctx);
  const attributes = attributesOf(node);
  checkAttributes(analogyKind.attributes, attributes, ctx, field, line);
  let breaks: string | undefined;
  const rest: RootContent[] = [];
  for (const child of contentOf(node)) {
    if (child.type === "leafDirective" && child.name === "breaks") {
      if (breaks !== undefined) {
        ctx.diagnostics.push(
          error(
            "block.misplaced",
            ctx.file,
            `${field}.breaks`,
            "an analogy has only one `breaks`",
            lineOf(child, ctx),
          ),
        );
      }
      breaks = textOf(child);
    } else {
      rest.push(child);
    }
  }
  return {
    kind: "analogy",
    familiar: attributes.familiar,
    concept: attributes.concept,
    breaks,
    blocks: buildBlocks(rest, ctx, kinds, { rich: false, where: "inside an analogy", field }),
    line,
  };
}

function buildHunch(
  node: ContainerDirective,
  ctx: MarkdownContext,
  kinds: Map<string, number | undefined>,
): Hunch {
  const line = lineOf(node, ctx);
  checkAttributes(hunchKind.attributes, attributesOf(node), ctx, "hunch", line);
  let reveal: Block[] | undefined;
  const prompt: RootContent[] = [];
  for (const child of contentOf(node)) {
    if (child.type === "containerDirective" && child.name === "reveal") {
      if (reveal !== undefined) {
        ctx.diagnostics.push(
          error(
            "layer.hunch.reveal",
            ctx.file,
            "hunch.reveal",
            "a hunch has only one reveal",
            lineOf(child, ctx),
          ),
        );
      }
      reveal = buildBlocks(contentOf(child), ctx, kinds, {
        rich: false,
        where: "inside a reveal",
        field: "hunch.reveal",
      });
    } else {
      prompt.push(child);
    }
  }
  return {
    prompt: buildBlocks(prompt, ctx, kinds, {
      rich: false,
      where: "inside a hunch",
      field: "hunch",
    }),
    reveal,
    line,
  };
}

function beatField(id: string | undefined, index: number): string {
  return id === undefined ? `beat[${index}]` : `beat#${id}`;
}

function buildBeat(
  node: ContainerDirective,
  index: number,
  ctx: MarkdownContext,
  kinds: Map<string, number | undefined>,
): Beat {
  const line = lineOf(node, ctx);
  const attributes = attributesOf(node);
  const field = beatField(attributes.id, index);
  checkAttributes(beatKind.attributes, attributes, ctx, field, line);
  return {
    id: attributes.id,
    cite: citeList(attributes.cite),
    blocks: buildBlocks(contentOf(node), ctx, kinds, { rich: true, where: "inside a beat", field }),
    line,
  };
}

function buildCheatsheet(node: ContainerDirective, ctx: MarkdownContext): Cheatsheet {
  const rows: CheatsheetRow[] = [];
  for (const child of contentOf(node)) {
    const line = lineOf(child, ctx);
    if (child.type === "leafDirective" && child.name === "row") {
      const attributes = attributesOf(child);
      const field =
        attributes.id === undefined
          ? `cheatsheet.row[${rows.length}]`
          : `cheatsheet.row#${attributes.id}`;
      checkAttributes(cheatsheetRowAttributesSchema, attributes, ctx, field, line);
      rows.push({
        id: attributes.id,
        term: attributes.term,
        text: textOf(child),
        cite: citeList(attributes.cite),
        line,
      });
    } else if (isDirective(child)) {
      reportDirective(child, "inside a cheat sheet", ctx, "cheatsheet", "block.misplaced");
    } else {
      ctx.diagnostics.push(
        error(
          "block.misplaced",
          ctx.file,
          "cheatsheet",
          "a cheat sheet holds only `row` leaves",
          line,
        ),
      );
    }
  }
  return { rows, line: lineOf(node, ctx) };
}

/** Turns a parsed layer body into typed blocks, adding parse diagnostics to `ctx`. */
export function buildLayerBody(root: Root, ctx: MarkdownContext): LayerBody {
  const links = sanitizeTree(root, ctx);
  const kinds = new Map<string, number | undefined>();
  const hunches: Hunch[] = [];
  const beats: Beat[] = [];
  const cheatsheets: Cheatsheet[] = [];
  const outline: OutlineEntry[] = [];
  let extraWords = 0;
  for (const node of root.children) {
    const line = lineOf(node, ctx);
    if (node.type === "containerDirective" && node.name === "hunch") {
      hunches.push(buildHunch(node, ctx, kinds));
      outline.push({ kind: "hunch", line });
    } else if (node.type === "containerDirective" && node.name === "beat") {
      beats.push(buildBeat(node, beats.length, ctx, kinds));
      outline.push({ kind: "beat", line });
    } else if (node.type === "containerDirective" && node.name === "cheatsheet") {
      if (!kinds.has("cheatsheet")) {
        kinds.set("cheatsheet", line);
      }
      const sheet = buildCheatsheet(node, ctx);
      for (const row of sheet.rows) {
        extraWords += row.term?.split(/\s+/u).filter((w) => w !== "").length ?? 0;
      }
      cheatsheets.push(sheet);
      outline.push({ kind: "cheatsheet", line });
    } else if (isDirective(node)) {
      reportDirective(node, "at the top level of a layer", ctx, "(body)", "layer.body.unexpected");
    } else {
      ctx.diagnostics.push(
        error(
          "layer.body.unexpected",
          ctx.file,
          "(body)",
          "only a hunch, beats and a cheat sheet may appear at the top level of a layer",
          line,
        ),
      );
    }
  }
  return {
    hunches,
    beats,
    cheatsheets,
    outline,
    links,
    kindsUsed: kinds,
    wordCount: countWords(root) + extraWords,
  };
}

/** Every analogy in a layer's beats. */
export function analogiesOf(body: LayerBody): Extract<Block, { kind: "analogy" }>[] {
  const out: Extract<Block, { kind: "analogy" }>[] = [];
  for (const beat of body.beats) {
    for (const block of beat.blocks) {
      if (block.kind === "analogy") {
        out.push(block);
      }
    }
  }
  return out;
}

/** Field name of a beat for diagnostics. */
export { beatField };
