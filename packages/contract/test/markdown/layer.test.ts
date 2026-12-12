import { describe, expect, it } from "vitest";
import type { Diagnostic } from "../../src/index.js";
import { parseMarkdown, splitFrontMatter } from "../../src/index.js";
import { buildLayerBody } from "../../src/markdown/layer.js";
import type { MarkdownContext } from "../../src/markdown/parse.js";
import { countWords } from "../../src/markdown/parse.js";

function build(body: string, lineOffset = 0) {
  const diagnostics: Diagnostic[] = [];
  const ctx: MarkdownContext = { file: "nodes/n/L0.md", source: body, lineOffset, diagnostics };
  return { layer: buildLayerBody(parseMarkdown(body), ctx), diagnostics };
}

const FULL = `::::hunch
Guess what happens?

:::reveal
This happens.
:::
::::

::::beat{#b1 cite="s1 s2"}
First idea with a [link](node:other) and \`code\`.

:::callout{type=tip}
A tip.
:::
::::

::::beat{#b2 cite="s1"}
:::compare
| A | B |
|---|---|
| 1 | 2 |
:::

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`
::::

::::beat{#b3}
:::analogy{familiar="A shop" concept="A queue"}
People wait in line.
::breaks[Shops let you leave the line.]
:::
::::

:::cheatsheet
::row[A definition.]{#r1 term="Queue" cite="s1"}
:::
`;

describe("buildLayerBody", () => {
  it("turns a full layer into typed blocks", () => {
    const { layer, diagnostics } = build(FULL);
    expect(diagnostics).toEqual([]);
    expect(layer.outline.map((o) => o.kind)).toEqual([
      "hunch",
      "beat",
      "beat",
      "beat",
      "cheatsheet",
    ]);
    expect(layer.hunches[0]?.reveal?.length).toBe(1);
    expect(layer.beats.map((b) => [b.id, b.cite])).toEqual([
      ["b1", ["s1", "s2"]],
      ["b2", ["s1"]],
      ["b3", []],
    ]);
    expect(layer.beats[0]?.blocks.map((b) => b.kind)).toEqual(["prose", "callout"]);
    const compare = layer.beats[1]?.blocks[0];
    expect(compare).toMatchObject({ kind: "compare", columns: ["A", "B"], rows: [["1", "2"]] });
    expect(layer.beats[1]?.blocks[1]).toMatchObject({
      kind: "diagram",
      code: "flowchart LR\n  A --> B",
    });
    expect(layer.beats[2]?.blocks[0]).toMatchObject({
      kind: "analogy",
      familiar: "A shop",
      concept: "A queue",
      breaks: "Shops let you leave the line.",
    });
    expect(layer.cheatsheets[0]?.rows[0]).toMatchObject({
      id: "r1",
      term: "Queue",
      text: "A definition.",
      cite: ["s1"],
    });
    expect([...layer.kindsUsed.keys()].sort()).toEqual([
      "analogy",
      "callout",
      "cheatsheet",
      "compare",
      "diagram",
    ]);
    expect(layer.links).toEqual([{ url: "node:other", line: 10 }]);
  });

  it("keeps line numbers, shifted past the front matter", () => {
    const { layer } = build(FULL, 7);
    expect(layer.hunches[0]?.line).toBe(8);
    expect(layer.beats[0]?.line).toBe(16);
  });

  it("parses CRLF input to the same shape", () => {
    const lf = build(FULL).layer;
    const crlf = build(FULL.replace(/\n/g, "\r\n")).layer;
    expect(crlf.outline).toEqual(lf.outline);
    expect(crlf.wordCount).toBe(lf.wordCount);
    expect(crlf.beats.map((b) => b.cite)).toEqual(lf.beats.map((b) => b.cite));
  });

  it("reports an unknown container directive as an unknown kind, at its line", () => {
    const { diagnostics } = build("::::beat{#b1}\nx\n\n:::sparkle\nhi\n:::\n::::\n");
    expect(diagnostics).toEqual([expect.objectContaining({ code: "kind.unknown", line: 4 })]);
    expect(diagnostics[0]?.message).toContain("kind proposal");
  });

  it("reports a known directive in the wrong place", () => {
    const { diagnostics } = build(":::callout{type=tip}\nx\n:::\n");
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: "layer.body.unexpected", line: 1 }),
    ]);
  });

  it("reports loose top-level prose", () => {
    const { diagnostics } = build("Just a paragraph.\n");
    expect(diagnostics).toEqual([expect.objectContaining({ code: "layer.body.unexpected" })]);
  });

  it("turns colon text back into prose, warning only for deliberate inline directives", () => {
    const { layer, diagnostics } = build(
      '::::beat{#b1}\nratio 3:1 at 10:30 and :spark[x]{y="z"}\n::::\n',
    );
    const prose = layer.beats[0]?.blocks[0];
    expect(prose?.kind).toBe("prose");
    expect(JSON.stringify(prose)).toContain("3");
    expect(JSON.stringify(prose)).toContain(":1");
    expect(JSON.stringify(prose)).toContain(":30");
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: "kind.unknown.inline", severity: "warning" }),
    ]);
  });

  it("rejects raw HTML and images", () => {
    const { diagnostics } = build(
      "::::beat{#b1}\n<b>bold</b>\n\n![alt](https://x.test/a.png)\n::::\n",
    );
    expect(diagnostics.map((d) => d.code).sort()).toEqual(["content.html", "content.image"]);
  });

  it("reports invalid attributes against the kind schema", () => {
    const { diagnostics } = build(
      '::::beat{#b1 colour="red"}\n:::callout{type=danger}\nx\n:::\n::::\n',
    );
    expect(diagnostics.map((d) => [d.code, d.field])).toEqual([
      ["kind.attributes", "beat#b1"],
      ["kind.attributes", "beat#b1.callout"],
    ]);
  });

  it("rejects a cite that is not a list of ids", () => {
    const { diagnostics } = build('::::beat{#b1 cite="../x"}\nx\n::::\n');
    expect(diagnostics).toEqual([expect.objectContaining({ code: "kind.attributes" })]);
  });

  it("reports a compare block without a proper table", () => {
    const { diagnostics } = build("::::beat{#b1}\n:::compare\nno table\n:::\n::::\n");
    expect(diagnostics.map((d) => d.code)).toContain("compare.table");
  });

  it("reports a one-column table", () => {
    const { diagnostics } = build("::::beat{#b1}\n:::compare\n| A |\n|---|\n| 1 |\n:::\n::::\n");
    expect(diagnostics.map((d) => d.code)).toEqual(["compare.table"]);
  });

  it("does not allow rich blocks inside a hunch", () => {
    const { diagnostics } = build("::::hunch\n:::callout{type=tip}\nx\n:::\n::::\n");
    expect(diagnostics.map((d) => d.code)).toEqual(["block.misplaced"]);
  });

  it("reports an empty Mermaid diagram", () => {
    const { diagnostics } = build("::::beat{#b1}\n```mermaid\n```\n::::\n");
    expect(diagnostics.map((d) => d.code)).toEqual(["diagram.empty"]);
  });
});

describe("splitFrontMatter", () => {
  it("splits front matter and counts the lines before the body", () => {
    const split = splitFrontMatter("---\na: 1\nb: 2\n---\nbody\n");
    expect(split).toEqual({
      frontMatter: "a: 1\nb: 2\n",
      unterminated: false,
      body: "body\n",
      bodyLineOffset: 4,
    });
  });

  it("handles a BOM and CRLF", () => {
    const split = splitFrontMatter("﻿---\r\na: 1\r\n---\r\nbody");
    expect(split.frontMatter).toBe("a: 1\r\n");
    expect(split.body).toBe("body");
  });

  it("reports a file without front matter, and an unterminated block", () => {
    expect(splitFrontMatter("body").frontMatter).toBeUndefined();
    expect(splitFrontMatter("---\na: 1\n").unterminated).toBe(true);
  });

  it("accepts empty front matter", () => {
    expect(splitFrontMatter("---\n---\nbody").frontMatter).toBe("");
  });
});

describe("countWords", () => {
  it("counts prose and inline code, not code blocks or Mermaid", () => {
    const root = parseMarkdown("One two `three`.\n\n```mermaid\nA --> B\n```\n\n```\nx y z\n```\n");
    expect(countWords(root)).toBe(3);
  });

  it("counts accented words once", () => {
    expect(countWords(parseMarkdown("está embarazada, café"))).toBe(3);
  });
});
