import { describe, expect, it } from "vitest";
import { stripComments } from "./strip-comments.ts";

describe("stripComments", () => {
  it("blanks line comments but keeps the code before them", () => {
    expect(stripComments("const a = 1; // see #123")).toBe(`const a = 1; ${" ".repeat(11)}`);
  });

  it("blanks block comments and keeps their newlines", () => {
    const result = stripComments("a /* x\ny */ b");
    expect(result.split("\n")).toHaveLength(2);
    expect(result.replace(/\s+/g, "")).toBe("ab");
  });

  it("keeps CRLF newlines inside block comments", () => {
    expect(stripComments("/* a\r\nb */x")).toBe("    \r\n    x");
  });

  it.each([
    ['"//not a comment"', '"//not a comment"'],
    ["'/* nor this */'", "'/* nor this */'"],
    ["`url(//x) ${y}`", "`url(//x) ${y}`"],
    ['"a \\" // still string"', '"a \\" // still string"'],
  ])("leaves strings alone: %s", (input, expected) => {
    expect(stripComments(input)).toBe(expected);
  });

  it("handles an unterminated block comment", () => {
    expect(stripComments("a /* b")).toBe("a     ");
  });

  it("ends an unterminated single-quoted string at the newline", () => {
    expect(stripComments("'abc\n// c")).toBe("'abc\n    ");
  });

  it("in CSS mode keeps // and treats backticks as text", () => {
    expect(stripComments("a { background: url(//cdn/x.png); } /* c */", "css")).toBe(
      `a { background: url(//cdn/x.png); } ${" ".repeat(7)}`,
    );
  });
});

describe("stripComments with blankStrings", () => {
  it("blanks string and template contents but keeps the quotes", () => {
    expect(stripComments('a("b", `c${d}`)', "js", { blankStrings: true })).toBe('a(" ", `     `)');
  });

  it("blanks escaped characters inside strings", () => {
    expect(stripComments('"a\\"b"', "js", { blankStrings: true })).toBe('"    "');
  });
});
