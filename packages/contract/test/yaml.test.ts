import { describe, expect, it } from "vitest";
import { z } from "zod";
import { issuesToDiagnostics, parseYaml } from "../src/yaml.js";

describe("parseYaml", () => {
  it("parses a document and locates paths by line", () => {
    const { parsed, diagnostics } = parseYaml(
      "f.yaml",
      "a: 1\nlevels:\n  - x: 1\n  - wordBudget: 0\n",
    );
    expect(diagnostics).toEqual([]);
    expect(parsed?.value).toEqual({ a: 1, levels: [{ x: 1 }, { wordBudget: 0 }] });
    expect(parsed?.locate(["levels", 1, "wordBudget"])).toBe(4);
    expect(parsed?.locate(["a"])).toBe(1);
  });

  it("falls back to the nearest parent for a missing path", () => {
    const { parsed } = parseYaml("f.yaml", "a: 1\nlevels:\n  - x: 1\n");
    expect(parsed?.locate(["levels", 0, "missing"])).toBe(3);
  });

  it("reports a syntax error with its line", () => {
    const { parsed, diagnostics } = parseYaml("f.yaml", "a: 1\nb: [1, 2\nc: 3\n");
    expect(parsed).toBeUndefined();
    expect(diagnostics[0]?.code).toBe("yaml.syntax");
    expect(diagnostics[0]?.line).toBeGreaterThanOrEqual(2);
  });

  it("rejects duplicate keys", () => {
    const { diagnostics } = parseYaml("f.yaml", "a: 1\na: 2\n");
    expect(diagnostics.map((d) => d.code)).toContain("yaml.syntax");
  });

  it("rejects an alias bomb instead of expanding it", () => {
    const lines = ["a0: &a0 [x, x, x, x, x, x, x, x, x, x]"];
    for (let i = 1; i < 12; i += 1) {
      lines.push(
        `a${i}: &a${i} [${Array(10)
          .fill(`*a${i - 1}`)
          .join(", ")}]`,
      );
    }
    const { parsed, diagnostics } = parseYaml("bomb.yaml", `${lines.join("\n")}\n`);
    expect(parsed).toBeUndefined();
    expect(diagnostics[0]?.code).toBe("yaml.syntax");
  });

  it("keeps dates and yes/no as strings (core schema)", () => {
    const { parsed } = parseYaml("f.yaml", "d: 2026-12-11\ny: yes\n");
    expect(parsed?.value).toEqual({ d: "2026-12-11", y: "yes" });
  });
});

describe("issuesToDiagnostics", () => {
  it("maps paths to fields and lines, one diagnostic per unknown key", () => {
    const { parsed } = parseYaml("f.yaml", "a:\n  b: x\n  extra: 1\n  more: 2\n");
    const schema = z.strictObject({ a: z.strictObject({ b: z.number() }) });
    const result = schema.safeParse(parsed?.value);
    expect(result.success).toBe(false);
    if (result.success || parsed === undefined) {
      return;
    }
    const diagnostics = issuesToDiagnostics("f.yaml", result.error.issues, parsed.locate, {
      code: "x.bad",
    });
    expect(diagnostics.map((d) => [d.field, d.line, d.code])).toEqual(
      expect.arrayContaining([
        ["a.b", 2, "x.bad"],
        ["a.extra", 3, "x.bad"],
        ["a.more", 4, "x.bad"],
      ]),
    );
  });
});
