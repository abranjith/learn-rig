import { describe, expect, it } from "vitest";
import {
  FrontMatterEditError,
  setFrontMatterFields,
} from "../../src/markdown/front-matter-edit.js";
import { splitFrontMatter } from "../../src/markdown/parse.js";

const LF = [
  "---",
  "# provenance first",
  "status: draft # set by the runner",
  "generated: { by: hand, at: 2026-12-10T12:00:00Z }",
  "sources: [s1, s2]",
  "---",
  "",
  "Body with ---",
  "---",
  "and trailing spaces   ",
  "",
].join("\n");

describe("setFrontMatterFields", () => {
  it("replaces a value in place, keeping comments, order and the body", () => {
    const out = setFrontMatterFields(LF, { status: "reviewed" });
    expect(out).toBe(LF.replace("status: draft #", "status: reviewed #"));
    expect(splitFrontMatter(out).body).toBe(splitFrontMatter(LF).body);
  });

  it("keeps CRLF files CRLF and the body byte-identical", () => {
    const crlf = LF.replaceAll("\n", "\r\n");
    const out = setFrontMatterFields(crlf, { status: "reviewed", reviewedBy: "me" });
    expect(out.split("---\r\n").length).toBe(crlf.split("---\r\n").length);
    expect(out).toContain("status: reviewed # set by the runner\r\n");
    expect(out).toContain("sources: [s1, s2]\r\nreviewedBy: me\r\n---\r\n");
    expect(out.slice(out.indexOf("\r\nBody"))).toBe(crlf.slice(crlf.indexOf("\r\nBody")));
  });

  it("appends a new key before the closing line", () => {
    const out = setFrontMatterFields("---\nstatus: draft\n---\nBody\n", { flag: true, count: 2 });
    expect(out).toBe("---\nstatus: draft\nflag: true\ncount: 2\n---\nBody\n");
  });

  it("quotes values YAML would misread", () => {
    expect(setFrontMatterFields("---\nnote: x\n---\n", { note: "a: b" })).toBe(
      '---\nnote: "a: b"\n---\n',
    );
  });

  it("keeps a BOM", () => {
    expect(setFrontMatterFields("﻿---\nstatus: draft\n---\nB", { status: "reviewed" })).toBe(
      "﻿---\nstatus: reviewed\n---\nB",
    );
  });

  it("handles empty front matter", () => {
    expect(setFrontMatterFields("---\n---\nB", { status: "reviewed" })).toBe(
      "---\nstatus: reviewed\n---\nB",
    );
  });

  it.each([
    ["no front matter", "Just a body\n"],
    ["unterminated", "---\nstatus: draft\n"],
    ["not a mapping", "---\n- a\n---\n"],
    ["invalid YAML", "---\nstatus: [\n---\n"],
  ])("refuses %s", (_name, text) => {
    expect(() => setFrontMatterFields(text, { status: "reviewed" })).toThrow(FrontMatterEditError);
  });

  it("refuses to overwrite a non-scalar value", () => {
    expect(() => setFrontMatterFields(LF, { generated: "x" })).toThrow(/not a plain value/);
  });
});
