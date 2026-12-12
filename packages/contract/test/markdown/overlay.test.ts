import { describe, expect, it } from "vitest";
import type { Diagnostic } from "../../src/index.js";
import { parseMarkdown } from "../../src/index.js";
import { buildOverlayBody } from "../../src/markdown/overlay.js";

function build(body: string, lineOffset = 0) {
  const diagnostics: Diagnostic[] = [];
  const overlay = buildOverlayBody(parseMarkdown(body), {
    file: "nodes/n/bridges/b.md",
    source: body,
    lineOffset,
    diagnostics,
  });
  return { overlay, diagnostics };
}

const OVERLAY = `:::mapping
::map[Same idea.]{#m1 from="Old thing" to="New thing" cite="s1 s2"}
::map[Also close.]{#m2 from="Other" to="Another"}
:::

:::false-friends
- Looks the same, is not.
:::

:::breaks
Here the comparison fails. See [docs](https://example.test/x).
:::
`;

describe("buildOverlayBody", () => {
  it("builds mapping rows, false friends and breaks", () => {
    const { overlay, diagnostics } = build(OVERLAY);
    expect(diagnostics).toEqual([]);
    expect(overlay.mappings).toHaveLength(1);
    expect(overlay.mappings[0]?.rows).toEqual([
      {
        id: "m1",
        from: "Old thing",
        to: "New thing",
        note: "Same idea.",
        cite: ["s1", "s2"],
        line: 2,
      },
      { id: "m2", from: "Other", to: "Another", note: "Also close.", cite: [], line: 3 },
    ]);
    expect(overlay.falseFriends[0]).toMatchObject({ line: 6 });
    expect(overlay.falseFriends[0]?.text).toContain("Looks the same");
    expect(overlay.breaks[0]?.text).toContain("comparison fails");
    expect(overlay.links).toEqual([{ url: "https://example.test/x", line: 11 }]);
  });

  it("shifts lines past the front matter", () => {
    const { overlay } = build(OVERLAY, 8);
    expect(overlay.mappings[0]?.rows[0]?.line).toBe(10);
    expect(overlay.breaks[0]?.line).toBe(18);
  });

  it("keeps a row with missing fields for the gate to report", () => {
    const { overlay } = build(':::mapping\n::map[x]{#m1 from="A"}\n:::\n');
    expect(overlay.mappings[0]?.rows[0]).toMatchObject({ id: "m1", from: "A", to: undefined });
  });

  it("reports unknown attributes on a row", () => {
    const { diagnostics } = build(':::mapping\n::map[x]{#m1 from="A" to="B" weight="2"}\n:::\n');
    expect(diagnostics).toEqual([expect.objectContaining({ code: "kind.attributes", line: 2 })]);
  });

  it("reports stray content inside a mapping", () => {
    const { diagnostics } = build(":::mapping\nloose text\n:::\n");
    expect(diagnostics.map((d) => d.code)).toEqual(["bridge.body.unexpected"]);
  });

  it("reports an unknown directive as an unknown kind", () => {
    const { diagnostics } = build(":::sparkle\nx\n:::\n");
    expect(diagnostics.map((d) => d.code)).toEqual(["kind.unknown"]);
  });

  it("reports top-level prose", () => {
    const { diagnostics } = build("Loose.\n");
    expect(diagnostics.map((d) => d.code)).toEqual(["bridge.body.unexpected"]);
  });

  it("applies the HTML and image rules", () => {
    const { diagnostics } = build(":::breaks\n<i>x</i> ![a](https://x.test/a.png)\n:::\n");
    expect(diagnostics.map((d) => d.code).sort()).toEqual(["content.html", "content.image"]);
  });
});
