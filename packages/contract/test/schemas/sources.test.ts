import { describe, expect, it } from "vitest";
import { isSafeRelativePath, sourceRecordSchema } from "../../src/index.js";
import { check, edit, paperRigFiles, withCode } from "../helpers/rig-files.js";

const record = {
  id: "s1",
  via: { type: "web", tool: "WebFetch", url: "https://docs.example.test/a" },
  fetchedAt: "2026-12-10T12:00:00Z",
  hash: `sha256:${"a".repeat(64)}`,
};

describe("source record schema", () => {
  it("accepts web, mcp and local records", () => {
    expect(sourceRecordSchema.safeParse(record).success).toBe(true);
    expect(
      sourceRecordSchema.safeParse({
        ...record,
        via: { type: "mcp", source: "docs", tool: "read" },
      }).success,
    ).toBe(true);
    expect(
      sourceRecordSchema.safeParse({
        ...record,
        via: { type: "local", source: "notes", path: "a/b.md" },
      }).success,
    ).toBe(true);
  });

  it.each([
    ["an unknown via type", { ...record, via: { type: "ftp", url: "x" } }],
    ["a hash without its algorithm", { ...record, hash: "a".repeat(64) }],
    ["a date without time", { ...record, fetchedAt: "2026-12-10" }],
    ["raw content", { ...record, content: "the page text" }],
    [
      "a URL that is not a URL",
      { ...record, via: { type: "web", tool: "WebFetch", url: "not a url" } },
    ],
  ])("rejects %s", (_name, value) => {
    expect(sourceRecordSchema.safeParse(value).success).toBe(false);
  });
});

describe("isSafeRelativePath", () => {
  it.each(["notes.md", "a/b/c.md", "week-1/drills.md"])("accepts %s", (path) => {
    expect(isSafeRelativePath(path)).toBe(true);
  });

  it.each(["../secret", "a/../../b", "C:/x", "c:x", "/etc/x", "a\\b", "", "a//b", "./a", "a/\0"])(
    "rejects %j",
    (path) => {
      expect(isSafeRelativePath(path)).toBe(false);
    },
  );
});

describe("sources gate", () => {
  const FILE = "nodes/vpc-basics/sources.yaml";

  async function codes(from: string, to: string) {
    return (await check(edit(await paperRigFiles("aws-mini"), FILE, from, to))).diagnostics;
  }

  it("rejects an http URL", async () => {
    const found = withCode(
      await codes(
        "url: https://docs.aws.amazon.com/vpc/latest/userguide/how-it-works.html",
        "url: http://docs.aws.amazon.com/x",
      ),
      "source.url",
    );
    expect(found).toEqual([expect.objectContaining({ file: FILE, field: "records[1].via.url" })]);
  });

  it("rejects a web-search record", async () => {
    const found = await codes(
      "tool: WebFetch\n      url: https://docs.aws.amazon.com/vpc/latest/userguide/how-it-works.html",
      "tool: WebSearch\n      url: https://docs.aws.amazon.com/vpc/latest/userguide/how-it-works.html",
    );
    expect(withCode(found, "source.search-result")).toHaveLength(1);
  });

  it("rejects an unsafe local path", async () => {
    const found = await codes(
      "    via:\n      type: web\n      tool: WebFetch\n      url: https://docs.aws.amazon.com/vpc/latest/userguide/default-vpc.html",
      "    via:\n      type: local\n      source: notes\n      path: ../secret",
    );
    expect(withCode(found, "source.path")).toEqual([
      expect.objectContaining({ field: "records[2].via.path" }),
    ]);
  });

  it("rejects a duplicate record id", async () => {
    expect(withCode(await codes("- id: s2", "- id: s1"), "id.duplicate")).toHaveLength(1);
  });

  it("rejects a malformed record with its field", async () => {
    const found = await codes(
      "hash: sha256:a52f9d1ffb2ba0fcfeb7fcd8007b412bea44cede07df086a74679e801306a284\n  - id: s2",
      "hash: md5:x\n  - id: s2",
    );
    expect(found.some((d) => d.file === FILE && d.field === "records[0].hash")).toBe(true);
  });
});
