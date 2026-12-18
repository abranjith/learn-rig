import { expect, it } from "vitest";
import { parseNameStatus, parseNumstat, parseUnifiedDiff } from "../src/git/diff.js";

it("reads NUL-delimited paths, binary counts, renames and empty output", () => {
  expect(parseNumstat("2\t0\tadded\0-\t-\tbinary\0" + "1\t3\t\0old\tname\0new\nname\0")).toEqual([
    { path: "added", oldPath: null, binary: false, additions: 2, deletions: 0 },
    { path: "binary", oldPath: null, binary: true, additions: 0, deletions: 0 },
    { path: "new\nname", oldPath: "old\tname", binary: false, additions: 1, deletions: 3 },
  ]);
  expect(parseNumstat("")).toEqual([]);
  expect([...parseNameStatus("A\0new\0D\0old\0R100\0a\0b\0M\0binary\0")]).toEqual([
    ["new", "added"],
    ["old", "deleted"],
    ["b", "renamed"],
    ["binary", "modified"],
  ]);
});

const patch = [
  'diff --git "a/caf\\303\\251.md" "b/caf\\303\\251.md"',
  '--- "a/caf\\303\\251.md"',
  '+++ "b/caf\\303\\251.md"',
  "@@ -1,2 +1,2 @@",
  " context",
  "-old",
  "+new",
  "\\ No newline at end of file",
  "@@ -10 +10 @@ detail",
  "-the old ending",
  "+the new ending",
  "diff --git a/old place b/new place",
  "similarity index 100%",
  "rename from old place",
  "rename to new place",
  "diff --git a/extra b/extra",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/extra",
  "@@ -0,0 +1 @@",
  "++",
  "diff --git a/gone b/gone",
  "deleted file mode 100644",
  "--- a/gone",
  "+++ /dev/null",
  "@@ -1 +0,0 @@",
  "--",
  "diff --git a/image b/image",
  "Binary files a/image and b/image differ",
].join("\n");

it("unquotes paths and parses all file changes and hunk line kinds", () => {
  const files = parseUnifiedDiff(patch);
  expect(files.map(({ path, change }) => [path, change])).toEqual([
    ["café.md", "modified"],
    ["new place", "renamed"],
    ["extra", "added"],
    ["gone", "deleted"],
    ["image", "modified"],
  ]);
  expect(files[0]?.hunks[0]?.lines.map(({ kind }) => kind)).toEqual([
    "context",
    "del",
    "add",
    "note",
  ]);
  expect(files[0]?.hunks[1]).toMatchObject({ oldStart: 10, newStart: 10 });
  expect(files[1]?.oldPath).toBe("old place");
  expect(files[4]?.binary).toBe(true);
  expect(files[4]?.hunks).toEqual([]);
  expect(parseUnifiedDiff("")).toEqual([]);
});

it("caps file and line counts while preserving the first hunk lines", () => {
  const files = parseUnifiedDiff(patch, { maxFiles: 1, maxLinesPerFile: 3 });
  expect(files).toHaveLength(1);
  expect(files[0]).toMatchObject({ truncated: true });
  expect(files[0]?.hunks[0]?.lines.map(({ text }) => text)).toEqual(["context", "old", "new"]);
});
