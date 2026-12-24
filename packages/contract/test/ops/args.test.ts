import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  approveArgsSchema,
  bridgeAddArgsSchema,
  newArgsSchema,
  researchRequestSchema,
  reviseArgsSchema,
  reviseRequestSchema,
} from "../../src/index.js";

const DIR = "/srv/learn-rig/rigs/demo";

describe("newArgsSchema", () => {
  it("accepts a minimal interview and fills the defaults", () => {
    expect(newArgsSchema.parse({ id: "demo", topic: "Knots", dir: DIR })).toEqual({
      id: "demo",
      topic: "Knots",
      dir: DIR,
      license: "CC-BY-4.0",
      research: false,
      avoid: [],
      sources: { local: [], mcp: [], web: { domains: [], search: false } },
    });
  });

  it("accepts a full interview", () => {
    const args = {
      id: "demo",
      topic: "Knots",
      goal: "Tie ten knots",
      prior: "None",
      time: "10 minutes a day",
      compare: { familiar: "Sewing", id: "sewing", label: "Sewing" },
      license: "CC0-1.0",
      research: true,
      avoid: ["forum.example.com"],
      sources: { local: ["notes"], mcp: ["docs"], web: { domains: ["example.org"], search: true } },
      dir: "D:\\rigs\\demo",
    };
    expect(newArgsSchema.parse(args)).toEqual(args);
  });

  it.each([
    ["a missing topic", { id: "demo", dir: DIR }],
    ["an empty topic", { id: "demo", topic: "", dir: DIR }],
    ["a topic over 500 characters", { id: "demo", topic: "x".repeat(501), dir: DIR }],
    ["an invalid id", { id: "Demo Rig", topic: "t", dir: DIR }],
    ["a relative dir", { id: "demo", topic: "t", dir: "rigs/demo" }],
    ["a missing dir", { id: "demo", topic: "t" }],
    ["an unknown field", { id: "demo", topic: "t", dir: DIR, extra: 1 }],
    [
      "a compare label over 64",
      { id: "demo", topic: "t", dir: DIR, compare: { familiar: "x", label: "y".repeat(65) } },
    ],
    ["a compare without familiar", { id: "demo", topic: "t", dir: DIR, compare: { label: "y" } }],
    [
      "a web domain with a scheme",
      { id: "demo", topic: "t", dir: DIR, sources: { web: { domains: ["https://example.org"] } } },
    ],
    ["a source path", { id: "demo", topic: "t", dir: DIR, sources: { local: ["/tmp/notes"] } }],
  ])("rejects %s", (_name, args) => {
    expect(newArgsSchema.safeParse(args).success).toBe(false);
  });

  it("accepts Windows UNC and drive paths", () => {
    for (const dir of ["\\\\server\\share\\demo", "D:/rigs/demo"]) {
      expect(newArgsSchema.safeParse({ id: "demo", topic: "t", dir }).success).toBe(true);
    }
  });
});

describe("reviseArgsSchema", () => {
  it("accepts a note", () => {
    expect(reviseArgsSchema.parse({ note: "Split the first track" })).toEqual({
      note: "Split the first track",
    });
  });
  it.each([
    ["an empty note", { note: "" }],
    ["a blank note", { note: "   " }],
    ["a note over 2000 characters", { note: "x".repeat(2001) }],
    ["no note", {}],
  ])("rejects %s", (_name, args) => {
    expect(reviseArgsSchema.safeParse(args).success).toBe(false);
  });
});

describe("approveArgsSchema", () => {
  it("accepts nothing else", () => {
    expect(approveArgsSchema.parse({})).toEqual({});
    expect(approveArgsSchema.safeParse({ force: true }).success).toBe(false);
  });
});

describe("bridgeAddArgsSchema", () => {
  it("accepts a bridge with and without familiar", () => {
    expect(bridgeAddArgsSchema.parse({ bridge: "sewing", label: "Sewing" })).toEqual({
      bridge: "sewing",
      label: "Sewing",
    });
    expect(
      bridgeAddArgsSchema.parse({ bridge: "sewing", label: "Sewing", familiar: "Hand sewing" }),
    ).toEqual({ bridge: "sewing", label: "Sewing", familiar: "Hand sewing" });
  });
  it.each([
    ["an invalid id", { bridge: "Sewing", label: "Sewing" }],
    ["a label over 64", { bridge: "sewing", label: "x".repeat(65) }],
    ["an empty label", { bridge: "sewing", label: "" }],
    ["familiar over 200", { bridge: "sewing", label: "S", familiar: "x".repeat(201) }],
  ])("rejects %s", (_name, args) => {
    expect(bridgeAddArgsSchema.safeParse(args).success).toBe(false);
  });
});

describe("JSON Schema export", () => {
  it.each([
    ["new", newArgsSchema],
    ["revise", reviseArgsSchema],
    ["approve", approveArgsSchema],
    ["bridge-add", bridgeAddArgsSchema],
  ])("%s converts", (_name, schema) => {
    const json = z.toJSONSchema(schema, { io: "input" });
    expect(json.type).toBe("object");
  });
});

describe("reviseRequestSchema", () => {
  const deepen = { tracks: ["networking"] };
  it("takes a note, chapters to go deeper in, or both", () => {
    for (const args of [
      { note: "Add testing" },
      { deepen },
      { note: "Add testing", deepen: { ...deepen, to: "L1" }, noResearch: true },
      { deepen, shareNames: `sha256:${"a".repeat(64)}`, keepPrivate: ["networking", "l1"] },
    ]) {
      expect(reviseRequestSchema.parse(args)).toEqual(args);
    }
  });
  it.each([
    [{}],
    [{ noResearch: true }],
    [{ note: "  ", deepen }],
    [{ note: "x".repeat(2001) }],
    [{ deepen: { tracks: [] } }],
    [{ deepen: { tracks: ["../networking"] } }],
    [{ deepen: { tracks: ["networking"], to: "deep" } }],
    [{ deepen: { ...deepen, noResearch: true } }],
    [{ deepen, shareNames: "yes" }],
    [{ deepen, extra: true }],
  ])("refuses %j", (args) => {
    expect(reviseRequestSchema.safeParse(args).success).toBe(false);
  });
});

describe("researchRequestSchema", () => {
  it("leaves out what only learn-rig's own commands set", () => {
    const args = { pending: true, tracks: ["networking"], keepPrivate: ["l1"] };
    expect(researchRequestSchema.parse(args)).toEqual(args);
    expect(researchRequestSchema.parse({})).toEqual({});
    for (const extra of [{ mode: "notes" }, { redo: true }, { topics: ["a"] }, { note: "x" }]) {
      expect(researchRequestSchema.safeParse(extra).success).toBe(false);
    }
  });
});
