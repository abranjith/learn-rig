import { commitIdSchema, type JobChanges } from "@learn-rig/contract";
import { execa } from "execa";
import { ApiError } from "../errors.js";
import { parseNameStatus, parseNumstat, parseUnifiedDiff } from "./diff.js";

type Commit = Pick<JobChanges["commits"][number], "seq" | "sha" | "scope" | "committedAt">;
type GitResult = {
  stdout: string;
  stderr: string;
  exitCode?: number | undefined;
  failed: boolean;
  isMaxBuffer: boolean;
};
type RunGit = (args: string[], cwd: string, maxBuffer: number) => Promise<GitResult>;

const execGit: RunGit = async (args, cwd, maxBuffer) =>
  await execa("git", args, {
    cwd,
    reject: false,
    stripFinalNewline: false,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" },
    timeout: 10_000,
    maxBuffer,
  });

export class GitChangesError extends ApiError {
  readonly command: string;
  readonly stderr: string;

  constructor(command: string, stderr: string) {
    super(500, "git_failed", "Git could not read the job's changes");
    this.command = command;
    this.stderr = stderr.slice(0, 1000);
  }
}

/** Read each recorded commit independently, scoped to the catalog's rig folder. */
export async function readJobChanges({
  rigPath,
  commits,
  limits = {},
  runGit = execGit,
}: {
  rigPath: string;
  commits: readonly Commit[];
  limits?: { maxBuffer?: number; maxFiles?: number; maxLinesPerFile?: number };
  runGit?: RunGit;
}): Promise<Pick<JobChanges, "commits" | "totals">> {
  const totals = { commits: commits.length, files: 0, additions: 0, deletions: 0 };
  const entries: JobChanges["commits"] = [];
  if (!commits.length) return { commits: entries, totals };

  async function git(args: string[], cwd = rigPath, cap = 8 * 1024 * 1024) {
    try {
      return await runGit(args, cwd, cap);
    } catch {
      throw new GitChangesError(args[0] ?? "git", "");
    }
  }
  function requireSuccess(command: string, result: GitResult) {
    if (result.failed) throw new GitChangesError(command, result.stderr);
    return result.stdout;
  }

  const top = await git(["rev-parse", "--show-toplevel"]);
  if (top.failed && top.stderr.includes("not a git repository")) {
    throw new ApiError(409, "not_a_repository", "The rig folder is outside a Git repository");
  }
  const root = requireSuccess("rev-parse", top).replace(/\r?\n$/, "");
  const prefix = requireSuccess("rev-parse", await git(["rev-parse", "--show-prefix"])).replace(
    /\r?\n$/,
    "",
  );
  const relative = (path: string) => (path.startsWith(prefix) ? path.slice(prefix.length) : null);
  for (const commit of [...commits].sort((a, b) => a.seq - b.seq)) {
    const sha = commitIdSchema.safeParse(commit.sha);
    if (!sha.success) throw new GitChangesError("cat-file", "Invalid recorded commit ID");
    const exists = await git(["cat-file", "-e", `${sha.data}^{commit}`], root);
    if (exists.failed) {
      if (exists.exitCode !== 1 && !exists.stderr.includes("Not a valid object name")) {
        requireSuccess("cat-file", exists);
      }
      entries.push({
        ...commit,
        state: "missing",
        onBranch: false,
        subject: "",
        files: [],
        truncated: false,
      });
      continue;
    }
    const branch = await git(["merge-base", "--is-ancestor", sha.data, "HEAD"], root);
    if (branch.failed && branch.exitCode !== 1) requireSuccess("merge-base", branch);
    const subject =
      requireSuccess("show", await git(["show", "-s", "--format=%s", sha.data], root))
        .split(/\r?\n/, 1)[0]
        ?.slice(0, 200) ?? "";
    const common = [
      "show",
      "--format=",
      "--no-notes",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "-M",
    ];
    const scope = [sha.data, "--", `:(literal)${prefix}`];
    const counts = parseNumstat(
      requireSuccess("show", await git([...common, "--numstat", "-z", ...scope], root)),
    );
    const patch = await git(
      [...common, "--patch", "--unified=3", "--src-prefix=a/", "--dst-prefix=b/", ...scope],
      root,
      limits.maxBuffer,
    );
    const patches = patch.isMaxBuffer
      ? []
      : parseUnifiedDiff(requireSuccess("show", patch), limits);
    const byPath = new Map(patches.map((file) => [file.path, file]));
    const changes = counts.some((count) => !byPath.has(count.path))
      ? parseNameStatus(
          requireSuccess("show", await git([...common, "--name-status", "-z", ...scope], root)),
        )
      : undefined;
    const files: JobChanges["commits"][number]["files"] = [];
    for (const [index, count] of counts.entries()) {
      const path = relative(count.path);
      if (!path) continue;
      const details = byPath.get(count.path);
      const truncated =
        patch.isMaxBuffer ||
        !!details?.truncated ||
        (index >= (limits.maxFiles ?? 300) && !details && !count.binary);
      const oldPath = count.oldPath ? relative(count.oldPath) : null;
      const change = changes?.get(count.path) ?? details?.change;
      files.push({
        ...count,
        path,
        oldPath,
        truncated,
        change: oldPath ? "renamed" : change === "renamed" ? "added" : (change ?? "modified"),
        hunks: details?.hunks ?? [],
      });
      totals.files++;
      totals.additions += count.additions;
      totals.deletions += count.deletions;
    }
    entries.push({
      ...commit,
      state: "present",
      onBranch: !branch.failed,
      subject,
      files,
      truncated: patch.isMaxBuffer || files.some((file) => file.truncated),
    });
  }
  return { commits: entries, totals };
}
