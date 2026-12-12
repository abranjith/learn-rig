import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  hashLayerBody,
  hashOverlayBody,
  hashPracticeItem,
  normalizeText,
  sha256,
} from "../src/index.js";
import { check, edit, paperRigFiles } from "./helpers/rig-files.js";

describe("normalizeText", () => {
  it.each([
    ["a\r\nb\r\n", "a\nb\n"],
    ["a\rb", "a\nb\n"],
    ["﻿a", "a\n"],
    ["a  \nb\t\n", "a\nb\n"],
    ["\n\n a\n\n\n", " a\n"],
    ["a\n\n\nb", "a\n\n\nb\n"],
    ["", "\n"],
    ["café", "café\n"],
  ])("%j → %j", (input, output) => {
    expect(normalizeText(input)).toBe(output);
  });
});

describe("canonicalJson", () => {
  it("sorts keys at every depth and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[{"y":2,"z":1}]},"b":1}',
    );
  });

  it("keeps array order", () => {
    expect(canonicalJson([3, 1, 2])).toBe("[3,1,2]");
  });
});

describe("hashes", () => {
  it("are pinned (golden values)", async () => {
    expect(await sha256("abc")).toBe(
      "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(await hashLayerBody("abc")).toBe(await sha256("abc\n"));
    expect(await hashLayerBody("abc")).toBe(
      "sha256:edeaaff3f1774ad2888673770c6d64097e391bc362d7d6fb34982ddf0efd18cb",
    );
    expect(await hashPracticeItem({ kind: "choice", payload: { b: 1, a: 2 } })).toBe(
      await sha256('{"kind":"choice","payload":{"a":2,"b":1}}'),
    );
  });

  it("ignore line endings, trailing space, blank edges and Unicode form", async () => {
    const base = await hashLayerBody("Café line\n\nnext\n");
    expect(await hashLayerBody("\r\nCafé line  \r\n\r\nnext\r\n\r\n")).toBe(base);
    expect(await hashOverlayBody("Café line\n\nnext")).toBe(base);
  });

  it("change when the text changes", async () => {
    expect(await hashLayerBody("a b")).not.toBe(await hashLayerBody("a  b"));
    expect(await hashLayerBody("a\nb")).not.toBe(await hashLayerBody("a\n\nb"));
  });

  it("ignore payload key order", async () => {
    expect(await hashPracticeItem({ kind: "flashcard", payload: { front: "f", back: "b" } })).toBe(
      await hashPracticeItem({ kind: "flashcard", payload: { back: "b", front: "f" } }),
    );
  });
});

describe("hashes set by loadRig", () => {
  async function load(files: Record<string, string>) {
    const { result } = await check(files);
    const content = result.rig?.content.get("vpc-basics");
    return {
      layer: content?.layers.find((l) => l.level === 0)?.contentHash,
      item: content?.practice.find((i) => i.id === "q-vpc-range")?.contentHash,
    };
  }

  it("a front-matter change leaves the layer hash alone", async () => {
    const files = await paperRigFiles("aws-mini");
    const before = await load(files);
    const after = await load(
      edit(files, "nodes/vpc-basics/L0.md", "status: draft", "status: reviewed"),
    );
    expect(after.layer).toBe(before.layer);
    expect(before.layer).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("CRLF files hash like LF files", async () => {
    const files = await paperRigFiles("aws-mini");
    const crlf = {
      ...files,
      "nodes/vpc-basics/L0.md": (files["nodes/vpc-basics/L0.md"] ?? "").replace(/\n/g, "\r\n"),
    };
    expect((await load(crlf)).layer).toBe((await load(files)).layer);
  });

  it("retiring an item or changing its envelope leaves its hash alone; a payload change does not", async () => {
    const files = await paperRigFiles("aws-mini");
    const before = await load(files);
    const retired = edit(
      files,
      "nodes/vpc-basics/practice.yaml",
      "    tests: b1\n",
      "    tests: b1\n    retired: true\n",
    );
    expect((await load(retired)).item).toBe(before.item);
    const changed = edit(
      files,
      "nodes/vpc-basics/practice.yaml",
      "What do you choose when",
      "What must you choose when",
    );
    expect((await load(changed)).item).not.toBe(before.item);
  });
});
