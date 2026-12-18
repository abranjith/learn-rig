export interface DiffLine {
  kind: "context" | "add" | "del" | "note";
  text: string;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  newStart: number;
  lines: DiffLine[];
}

export type FileChange = "added" | "modified" | "deleted" | "renamed";

/** Name-status preserves file types when the patch is too large to read. */
export function parseNameStatus(text: string): Map<string, FileChange> {
  const changes = new Map<string, FileChange>();
  const fields = text.split("\0");
  for (let i = 0; i < fields.length; i++) {
    const status = fields[i]?.[0];
    if (!status) continue;
    const firstPath = fields[++i];
    const path = status === "R" ? fields[++i] : firstPath;
    if (!path) continue;
    changes.set(
      path,
      status === "R"
        ? "renamed"
        : status === "A"
          ? "added"
          : status === "D"
            ? "deleted"
            : "modified",
    );
  }
  return changes;
}

interface FileCounts {
  path: string;
  oldPath: string | null;
  binary: boolean;
  additions: number;
  deletions: number;
}

/** Git's -z numstat format gives renamed paths as two separate NUL fields. */
export function parseNumstat(text: string): FileCounts[] {
  const records = text.split("\0");
  const files: FileCounts[] = [];
  for (let i = 0; i < records.length; i++) {
    const record = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(records[i] ?? "");
    if (!record) continue;
    const [, added, deleted, name] = record;
    const oldPath = name === "" ? (records[++i] ?? null) : null;
    const path = name || records[++i];
    if (!path) continue;
    files.push({
      path,
      oldPath,
      binary: added === "-" || deleted === "-",
      additions: Number(added) || 0,
      deletions: Number(deleted) || 0,
    });
  }
  return files;
}

const escapes: Record<string, string> = {
  a: "\x07",
  b: "\b",
  t: "\t",
  n: "\n",
  v: "\v",
  f: "\f",
  r: "\r",
};

/** Octal escapes represent bytes, so decode the complete path as UTF-8. */
function unquote(path: string): string {
  if (!path.startsWith('"')) return path;
  const bytes: Buffer[] = [];
  for (const match of path.slice(1, -1).matchAll(/\\([0-7]{3}|.)|([^\\]+)/g)) {
    const [, escaped, literal] = match;
    if (literal !== undefined) bytes.push(Buffer.from(literal));
    else if (escaped !== undefined) {
      bytes.push(
        /^[0-7]{3}$/.test(escaped)
          ? Buffer.from([Number.parseInt(escaped, 8)])
          : Buffer.from(escapes[escaped] ?? escaped),
      );
    }
  }
  return Buffer.concat(bytes).toString("utf8");
}

interface PatchFile {
  path: string;
  oldPath: string | null;
  change: FileChange;
  binary: boolean;
  hunks: DiffHunk[];
  truncated: boolean;
}

export function parseUnifiedDiff(
  text: string,
  { maxFiles = 300, maxLinesPerFile = 3000 }: { maxFiles?: number; maxLinesPerFile?: number } = {},
): PatchFile[] {
  const files: PatchFile[] = [];
  let file: PatchFile | undefined;
  let hunk: DiffHunk | undefined;
  let lines = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      if (files.length >= maxFiles) break;
      const paths = /^diff --git (?:"(?:[^"\\]|\\.)*"|a\/.*?) ("(?:[^"\\]|\\.)*"|b\/.*)$/.exec(
        line,
      );
      file = {
        path: unquote(paths?.[1] ?? "").slice(2),
        oldPath: null,
        change: "modified",
        binary: false,
        hunks: [],
        truncated: false,
      };
      files.push(file);
      hunk = undefined;
      lines = 0;
      continue;
    }
    if (!file) continue;
    const starts = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (starts) {
      hunk = undefined;
      if (lines >= maxLinesPerFile) {
        file.truncated = true;
        continue;
      }
      hunk = { header: line, oldStart: Number(starts[1]), newStart: Number(starts[2]), lines: [] };
      file.hunks.push(hunk);
      continue;
    }
    if (hunk) {
      const kind = ({ " ": "context", "+": "add", "-": "del", "\\": "note" } as const)[
        line[0] as " " | "+" | "-" | "\\"
      ];
      if (!kind) continue;
      if (lines >= maxLinesPerFile) file.truncated = true;
      else hunk.lines.push({ kind, text: kind === "note" ? line : line.slice(1) });
      lines++;
      continue;
    }
    if (file.truncated) continue;
    if (line.startsWith("new file mode ")) file.change = "added";
    else if (line.startsWith("deleted file mode ")) file.change = "deleted";
    else if (line.startsWith("rename from ")) file.oldPath = unquote(line.slice(12));
    else if (line.startsWith("rename to ")) {
      file.change = "renamed";
      file.path = unquote(line.slice(10));
    } else if (line.startsWith("Binary files ") || line === "GIT binary patch") {
      file.binary = true;
    } else if (
      (line.startsWith("+++ ") && file.change !== "deleted") ||
      (line.startsWith("--- ") && file.change === "deleted")
    ) {
      // Git appends a tab after unquoted names containing spaces.
      file.path = unquote(line.slice(4).replace(/\t$/, "")).slice(2);
    }
  }
  return files;
}
