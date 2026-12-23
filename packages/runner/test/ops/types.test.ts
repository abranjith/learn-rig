import { describe, expect, it } from "vitest";
import { OPS } from "../../src/ops/registry.js";
import { type TaskPlan, validateWrites } from "../../src/ops/types.js";

const task: TaskPlan = { id: "t", scope: "node:a", nodes: ["a"] };
const codes = (writes: Record<string, string | null>, op = {}) =>
  validateWrites(writes, task, op).map((d) => `${d.file} ${d.code}`);

describe("validateWrites", () => {
  it("allows the task's own node folder, the manifest, curriculum and proposals", () => {
    expect(
      codes({
        "nodes/a/L0.md": "x",
        "nodes/a/bridges/b.md": "x",
        "nodes/a/practice.yaml": null,
        "rig.yaml": "x",
        "curriculum.yaml": "x",
        "proposals/kind.md": "x",
      }),
    ).toEqual([]);
  });

  it("refuses another node's folder", () => {
    expect(codes({ "nodes/b/L0.md": "x" })).toEqual(["nodes/b/L0.md write.outside-scope"]);
  });

  it.each([
    "../x",
    "nodes/a/../../x",
    "/abs",
    "C:/abs",
    "nodes\\a\\L0.md",
    ".git/config",
    "nodes/a/.git/x",
    "nodes//a",
    "",
  ])("refuses the path %j", (path) => {
    expect(codes({ [path]: "x" })[0]).toMatch(/write\.path\.invalid$/);
  });

  it("refuses root files and nested proposals unless allowed", () => {
    expect(codes({ "README.md": "x", "proposals/a/b.md": "x", "notes.txt": "x" })).toEqual([
      "README.md write.outside-scope",
      "proposals/a/b.md write.outside-scope",
      "notes.txt write.outside-scope",
    ]);
    expect(
      codes({ "README.md": "x", LICENSE: "x", ".gitignore": "x" }, { writesRootFiles: true }),
    ).toEqual([]);
  });

  it("an op that creates nodes may write any node folder", () => {
    expect(codes({ "nodes/z/L0.md": "x" }, { writesAnyNode: true })).toEqual([]);
  });

  it("refuses non-text content", () => {
    expect(codes({ "nodes/a/L0.md": 42 as unknown as string })).toEqual([
      "nodes/a/L0.md write.content.invalid",
    ]);
  });
});

describe("OPS", () => {
  it("no op can ask to run code: capabilities have only files, sources, web search and the open web", () => {
    for (const op of Object.values(OPS)) {
      if (op.mode === "agent") {
        expect(Object.keys(op.capabilities).sort()).toEqual([
          "files",
          "openWeb",
          "sources",
          "webSearch",
        ]);
        expect(Object.keys(op.capabilities.files).sort()).toEqual(["read", "write"]);
      }
    }
  });
});
