import { existsSync } from "node:fs";
import { open, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CURRICULUM_FILE,
  type JobLogEvent,
  NODES_DIR,
  parseJobLog,
  RESEARCH_FILE,
  type RevertArgs,
  RIG_MANIFEST_FILE,
  revertArgsSchema,
  ulidSchema,
} from "@learn-rig/contract";
import { parse as parseYaml } from "yaml";
import {
  describeCommits,
  filesAtHead,
  findJobCommits,
  findRevertOf,
  laterChanges,
  parentOf,
  type RigCommit,
  readBlob,
  rigHistory,
  touchedPaths,
  undoneCommits,
} from "../git/history.js";
import type { Repo } from "../git/repo.js";
import { jobLogPath } from "../job/log.js";
import { PipelineError } from "../pipeline/context.js";
import type { DeterministicOpDefinition, OpProblem, TaskPlan } from "./types.js";

/**
 * `rig revert <job-id>` (plan §6 "Git safety", FEAT-004 D10): undoes everything a job committed
 * in one restoring commit. Each file the job touched goes back to its content before the job's
 * first commit, or is deleted if it did not exist then.
 */

/** What a revert would do, worked out from the branch history. */
export interface RevertPlan {
  readonly jobId: string;
  /** The job's commits on this branch, oldest first. */
  readonly commits: readonly string[];
  /** The commit before the job's first one; null when the job's first commit is the root. */
  readonly base: string | null;
  /** Rig-relative paths the job touched, sorted. */
  readonly paths: readonly string[];
  /** Path → its content at `base`, or null to delete it. */
  readonly restore: Readonly<Record<string, string | null>>;
}

const MAX_LISTED = 10;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function short(commit: string): string {
  return commit.slice(0, 7);
}

function isCourseFile(path: string): boolean {
  return (
    path === CURRICULUM_FILE ||
    path === RESEARCH_FILE ||
    path.startsWith(`${NODES_DIR}/`) ||
    path.startsWith("proposals/")
  );
}

/**
 * Why undoing the job that made the course must wait: files of later jobs would stay behind
 * without a `rig.yaml`, and no gate can check what is no longer a course.
 */
async function strandedFiles(
  repo: Repo,
  jobId: string,
  history: readonly RigCommit[],
  job: Pick<RevertPlan, "commits" | "restore">,
): Promise<OpProblem | undefined> {
  const { commits, restore } = job;
  if (restore[RIG_MANIFEST_FILE] !== null) {
    return undefined;
  }
  const left = (await filesAtHead(repo)).filter(
    (path) => isCourseFile(path) && restore[path] !== null,
  );
  if (left.length === 0) {
    return undefined;
  }
  const later = new Set(
    await laterChanges(repo, commits[0] ?? "HEAD", left, [...commits, ...undoneCommits(history)]),
  );
  const entries = history.filter(({ commit }) => later.has(commit));
  const jobs = new Set(entries.flatMap((entry) => entry.jobs));
  const byHand = entries.filter((entry) => entry.jobs.length === 0).map(({ commit }) => commit);
  return {
    exitCode: 3,
    message: [
      `job ${jobId} made this course, and ${left.length} other course ${left.length === 1 ? "file" : "files"} would stay behind without it`,
      ...(jobs.size === 0
        ? []
        : ["undo these jobs first, newest first:", ...[...jobs].map((id) => `  rig revert ${id}`)]),
      ...(byHand.length === 0
        ? []
        : [
            "these commits were made by hand; undo them with git:",
            ...(await describeCommits(repo, byHand, MAX_LISTED)),
          ]),
    ].join("\n"),
  };
}

/**
 * Works out a revert, or why it is refused: the job has no commits on this branch (exit 2), it
 * was reverted already (3), later commits changed its files (3), a file it changed was not
 * UTF-8 text before (3), or it made the course and files of later jobs would stay behind (3).
 */
export async function planRevert(
  repo: Repo,
  jobId: string,
): Promise<{ readonly plan?: RevertPlan; readonly problems: readonly OpProblem[] }> {
  const history = await rigHistory(repo);
  const commits = findJobCommits(history, jobId);
  const first = commits[0];
  if (first === undefined) {
    return {
      problems: [
        {
          exitCode: 2,
          message: `job ${jobId} made no commits to this rig on the current branch (not found on this branch); check out the branch it ran on`,
        },
      ],
    };
  }
  const revertedBy = findRevertOf(history, jobId);
  if (revertedBy !== undefined) {
    return {
      problems: [
        { exitCode: 3, message: `job ${jobId} was already reverted by ${short(revertedBy)}` },
      ],
    };
  }
  const paths = await touchedPaths(repo, commits);
  // What was undone since left every file as it was before.
  const undone = undoneCommits(history);
  const later = await laterChanges(repo, first, paths, [...commits, ...undone]);
  if (later.length > 0) {
    return {
      problems: [
        {
          exitCode: 3,
          message: `files job ${jobId} changed were changed again by later commits:\n${(await describeCommits(repo, later, MAX_LISTED)).join("\n")}\nrevert those first, or undo the job by hand with git`,
        },
      ],
    };
  }
  const base = await parentOf(repo, first);
  const restore: Record<string, string | null> = {};
  const problems: OpProblem[] = [];
  for (const path of paths) {
    const bytes = base === null ? undefined : await readBlob(repo, base, path);
    if (bytes === undefined) {
      restore[path] = null;
      continue;
    }
    try {
      restore[path] = utf8.decode(bytes);
    } catch {
      problems.push({
        exitCode: 3,
        message: `cannot restore ${path}: it was not UTF-8 text before the job; restore it by hand with \`git checkout ${short(base ?? "")} -- ${path}\``,
      });
    }
  }
  const stranded = await strandedFiles(repo, jobId, history, { commits, restore });
  if (stranded !== undefined) {
    problems.push(stranded);
  }
  return problems.length > 0
    ? { problems }
    : { plan: { jobId, commits, base, paths, restore }, problems };
}

function nodesOf(paths: readonly string[]): string[] {
  const nodes = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/");
    if (parts[0] === NODES_DIR && parts.length >= 3 && parts[1] !== undefined) {
      nodes.add(parts[1]);
    }
  }
  return [...nodes].sort();
}

function revertPlanOf(task: TaskPlan): RevertPlan {
  return task.data as RevertPlan;
}

export const revertOp: DeterministicOpDefinition<RevertArgs> = {
  name: "revert",
  version: "1.0.0",
  mode: "deterministic",
  argsSchema: revertArgsSchema,
  requiresApproved: false,
  // It must be able to undo a bad state (D9), and removing ids a job added is the point (D10).
  requiresValidHead: false,
  idStability: false,
  exactWrites: true,
  mayRemoveRig: true,
  writesAnyNode: true,
  writesRootFiles: true,
  writesResearchFile: true,
  async checkRepo({ args, repo }) {
    return (await planRevert(repo, args.job)).problems;
  },
  async planTasks(ctx) {
    const { plan, problems } = await planRevert(ctx.repo, ctx.args.job);
    if (plan === undefined) {
      throw new PipelineError(
        3,
        problems.map((problem) => problem.message),
      );
    }
    return [{ id: "revert", scope: `job:${plan.jobId}`, nodes: nodesOf(plan.paths), data: plan }];
  },
  async apply(_ctx, task) {
    const plan = revertPlanOf(task);
    const count = plan.commits.length;
    return {
      writes: plan.restore,
      message: `revert job ${plan.jobId} (${count} commit${count === 1 ? "" : "s"})`,
      reverts: plan.jobId,
    };
  },
  async describeDryRun(_ctx, tasks) {
    const lines: string[] = [];
    for (const task of tasks) {
      const plan = revertPlanOf(task);
      lines.push(`would revert ${plan.commits.length} commit(s) of job ${plan.jobId}:`);
      lines.push(...plan.commits.map((commit) => `  ${short(commit)}`));
      for (const path of plan.paths) {
        lines.push(`would ${plan.restore[path] === null ? "delete" : "restore"} ${path}`);
      }
    }
    return lines;
  },
};

async function uuidAt(rigDir: string): Promise<string | undefined> {
  try {
    const manifest: unknown = parseYaml(await readFile(join(rigDir, RIG_MANIFEST_FILE), "utf8"));
    const uuid = (manifest as { uuid?: unknown } | null)?.uuid;
    return typeof uuid === "string" ? uuid : undefined;
  } catch {
    return undefined;
  }
}

/** The first line of a job log as an event, without reading a long log. */
async function firstEvent(path: string): Promise<JobLogEvent | undefined> {
  const file = await open(path, "r");
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(64 * 1024), 0, 64 * 1024, 0);
    const line = buffer.toString("utf8", 0, bytesRead).split("\n", 1)[0] ?? "";
    return parseJobLog(`${line}\n`).events[0];
  } finally {
    await file.close();
  }
}

/** The jobs a parent job started that made commits, newest first; undefined when it has none. */
async function childJobs(
  jobsDir: string,
  jobId: string,
): Promise<{ readonly id: string; readonly op: string; readonly commits: number }[] | undefined> {
  const names = await readdir(jobsDir).catch(() => []);
  // A child starts after its parent, so its ULID sorts after it.
  const later = names.filter((name) => name.endsWith(".jsonl") && name > `${jobId}.jsonl`);
  const children = [];
  for (const name of later.sort().reverse()) {
    const path = join(jobsDir, name);
    const start = await firstEvent(path).catch(() => undefined);
    if (start?.type === "job_start" && start.parent === jobId) {
      const { events } = parseJobLog(await readFile(path, "utf8"));
      const commits = events.filter((event) => event.type === "commit").length;
      children.push({ id: start.jobId, op: start.op, commits });
    }
  }
  return children.length === 0 ? undefined : children.filter((child) => child.commits > 0);
}

/** Why a job that only started other jobs is not undone, with the command for each of them. */
function parentRefusal(jobId: string, children: { id: string; op: string }[]): string {
  return children.length === 0
    ? `job ${jobId} only started other jobs, and none of them made a commit; there is nothing to undo`
    : [
        `job ${jobId} started other jobs, which are undone one at a time, newest first:`,
        ...children.map((child) => `  rig revert ${child.id}   (${child.op})`),
      ].join("\n");
}

/**
 * Finds the rig a job ran on: the folder its job log names, when that folder still holds the
 * same rig (same uuid); else `rigDir` (the rig flag, already resolved). Neither → exit 2. Also
 * exit 2 for a job that only started other jobs (`runParentJob`): those are undone one by one.
 */
export async function locateRevertRig(input: {
  readonly jobsDir: string;
  readonly jobId: string;
  readonly rigDir?: string;
  readonly preferRigDir?: boolean;
}): Promise<string> {
  const { jobsDir, jobId, rigDir, preferRigDir } = input;
  if (!ulidSchema.safeParse(jobId).success) {
    throw new PipelineError(2, [`"${jobId}" is not a job id (a 26-character ULID)`]);
  }
  const logFile = jobLogPath(jobsDir, jobId);
  let start: { readonly path: string; readonly uuid?: string | undefined } | undefined;
  if (existsSync(logFile)) {
    const parsed = parseJobLog(await readFile(logFile, "utf8"));
    const event = parsed.events.find((e) => e.type === "job_start");
    if (event?.type === "job_start") {
      start = event.rig;
    }
    if (!parsed.events.some((e) => e.type === "commit")) {
      const children = await childJobs(jobsDir, jobId);
      if (children !== undefined) {
        throw new PipelineError(2, [parentRefusal(jobId, children)]);
      }
    }
  }
  if (!preferRigDir && start !== undefined && existsSync(start.path)) {
    if (start.uuid === undefined || (await uuidAt(start.path)) === start.uuid) {
      return start.path;
    }
  }
  if (rigDir !== undefined) {
    const found = start?.uuid === undefined ? undefined : await uuidAt(rigDir);
    if (found !== undefined && found !== start?.uuid) {
      throw new PipelineError(2, [
        `the rig at ${rigDir} is not the rig job ${jobId} ran on (its uuid differs)`,
      ]);
    }
    return rigDir;
  }
  throw new PipelineError(2, [
    start === undefined
      ? `there is no job log for ${jobId}; pass --rig <rig> to name the rig it ran on`
      : `job ${jobId} ran on the rig at ${start.path}, which is no longer there; pass --rig <rig>`,
  ]);
}
