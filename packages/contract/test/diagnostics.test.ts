import { describe, expect, it } from "vitest";
import {
  countDiagnostics,
  diagnosticSchema,
  error,
  formatPath,
  hasErrors,
  sortDiagnostics,
  warning,
} from "../src/index.js";

describe("formatPath", () => {
  it.each([
    [["tracks", 1, "nodes", 0, "id"], "tracks[1].nodes[0].id"],
    [["uuid"], "uuid"],
    [[], "(root)"],
    [[0, "a"], "[0].a"],
  ])("formats %j as %s", (path, expected) => {
    expect(formatPath(path)).toBe(expected);
  });
});

describe("diagnostic helpers", () => {
  it("omits the line when it is unknown", () => {
    expect(error("c", "f", "x", "m")).toEqual({
      severity: "error",
      code: "c",
      file: "f",
      field: "x",
      message: "m",
    });
    expect(warning("c", "f", "x", "m", 3).line).toBe(3);
    expect(diagnosticSchema.safeParse(error("c", "f", "x", "m")).success).toBe(true);
  });

  it("counts and detects errors", () => {
    const list = [error("a", "f", "x", "m"), warning("b", "f", "x", "m")];
    expect(hasErrors(list)).toBe(true);
    expect(hasErrors([warning("b", "f", "x", "m")])).toBe(false);
    expect(countDiagnostics(list)).toEqual({ errors: 1, warnings: 1 });
  });

  it("sorts by file, line (unknown last), field and code without mutating", () => {
    const list = [
      error("z", "b.md", "x", "m", 1),
      error("a", "a.md", "x", "m"),
      error("b", "a.md", "y", "m", 5),
      error("a", "a.md", "x", "m", 5),
    ];
    const sorted = sortDiagnostics(list);
    expect(sorted.map((d) => `${d.file}:${d.line ?? "-"}:${d.field}:${d.code}`)).toEqual([
      "a.md:5:x:a",
      "a.md:5:y:b",
      "a.md:-:x:a",
      "b.md:1:x:z",
    ]);
    expect(list[0]?.code).toBe("z");
  });
});
