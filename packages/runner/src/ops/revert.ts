import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CURRICULUM_FILE,
  NODES_DIR,
  parseJobLog,
  RESEARCH_FILE,
  type RevertArgs,
  RIG_MANIFEST_FILE,
  revertArgsSchema,
  ulidSchema,
} from "@learn-rig/contract";
import pLimit from "p-limit";
import { parse as parseYaml } from "yaml";
import { buildLockPath } from "../build/lock.js";
import {
  blobIds,
  cancelledCommits,
  commitsByPath,
  describeCommits,
  effectiveHistory,
  filesAtHead,
  laterChanges,
  parentOf,
  type RigCommit,
  readBlob,
  rigHistory,
  undoneCommits,
} from "../git/history.js";
import type { Repo } from "../git/repo.js";
import { firstEvent, jobLogPath } from "../job/log.js";
import { lockHolder } from "../locks/lock-file.js";
import { PipelineError } from "../pipeline/context.js";
import type { DeterministicOpDefinition, OpProblem, TaskPlan } from "./types.js";

/**
 * `rig revert <id>` (plan §6 "Git safety", FEAT-004 D10, FEAT-026): undoes everything a job, a
 * build or a revision committed, in one restoring commit. Each file goes back to its content
 * before the first of those commits that touched it, or is deleted if it did not exist then.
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
  /** Path → its content before the job first touched it, or null to delete it. */
  readonly restore: Readonly<Record<string, string | null>>;
}

const MAX_LISTED = 10;
const FILES_AT_ONCE = 4;
/** Parents whose jobs are undone together; the children of others are undone one by one. */
const UNDONE_TOGETHER: ReadonlySet<string> = new Set(["build", "revise"]);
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

/** What to undo instead when later jobs changed the same files. */
function newerJobs(id: string, own: RigCommit, later: readonly RigCommit[]): string {
  const jobs = new Set(later.flatMap((entry) => entry.jobs));
  if (jobs.size === 0) return "revert those first, or undo the job by hand with git";
  const build = own.parents.find(
    (parent) => parent !== id && later.some((entry) => entry.parents.includes(parent)),
  );
  return [
    "undo the newest of these jobs first:",
    ...[...jobs].map((job) => `  rig revert ${job}`),
    ...(build === undefined
      ? []
      : ["or undo everything it was started with:", `  rig revert ${build}`]),
  ].join("\n");
}

/**
 * Works out a revert of a job, a build or a revision, or why it is refused: it has no commits on
 * this branch (exit 2), none of them count any more (3), later commits changed its files (3), a
 * file it changed was not UTF-8 text before (3), or it made the course and files of later jobs
 * would stay behind (3).
 *
 * Commits that were undone don't count, and neither do the commits that undid them. Each file is
 * looked at by itself: it goes back to just before the first of these commits that touched it, so
 * an edit made before that stays.
 */
export async function planRevert(
  repo: Repo,
  jobId: string,
): Promise<{ readonly plan?: RevertPlan; readonly problems: readonly OpProblem[] }> {
  const history = await rigHistory(repo);
  const all = history.filter(
    (entry) => entry.jobs.includes(jobId) || entry.parents.includes(jobId),
  );
  if (all.length === 0) {
    return {
      problems: [
        {
          exitCode: 2,
          message: `job ${jobId} made no commits to this rig on the current branch (not found on this branch); check out the branch it ran on`,
        },
      ],
    };
  }
  const cancelled = cancelledCommits(history);
  const undone = undoneCommits(history);
  const isOwn = (entry: RigCommit) => entry.jobs.includes(jobId) || entry.parents.includes(jobId);
  // A revert that still holds is neutral for other jobs, but can be undone itself.
  const own = all.filter(({ commit }) => !cancelled.has(commit)).reverse();
  const ownCommits = new Set(own.map(({ commit }) => commit));
  const counts = new Map(
    history
      .filter(({ commit }) => !undone.has(commit) || ownCommits.has(commit))
      .map((entry) => [entry.commit, entry]),
  );
  const first = own[0];
  if (first === undefined) {
    const names = new Set([jobId, ...all.flatMap(({ jobs, parents }) => [...jobs, ...parents])]);
    const by = history.find(({ reverts }) => reverts.some((id) => names.has(id)))?.commit;
    return {
      problems: [
        {
          exitCode: 3,
          message: `job ${jobId} was already reverted${by === undefined ? "" : ` by ${short(by)}`}`,
        },
      ],
    };
  }

  const touched = await commitsByPath(repo, first.commit);
  const files: { path: string; start: string; last: string }[] = [];
  const later = new Set<string>();
  for (const [path, touching] of touched) {
    const counting = touching.flatMap((commit) => counts.get(commit) ?? []);
    const start = counting.findLastIndex(isOwn);
    const last = counting[0];
    if (start === -1 || last === undefined) continue;
    for (const entry of counting.slice(0, start)) {
      if (!isOwn(entry)) later.add(entry.commit);
    }
    files.push({ path, start: counting[start]?.commit ?? "", last: last.commit });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  if (later.size > 0) {
    const entries = history.filter(({ commit }) => later.has(commit));
    const lines = await describeCommits(repo, [...later], MAX_LISTED);
    return {
      problems: [
        {
          exitCode: 3,
          message: `files job ${jobId} changed were changed again by later commits:\n${lines.join("\n")}\n${newerJobs(jobId, first, entries)}`,
        },
      ],
    };
  }
  // A merge can leave other content than any single commit wrote.
  const [atHead, atLast] = await Promise.all([
    blobIds(
      repo,
      files.map(({ path }) => ({ commit: "HEAD", path })),
    ),
    blobIds(
      repo,
      files.map(({ path, last }) => ({ commit: last, path })),
    ),
  ]);
  const changed = files.filter((_, index) => atHead[index] !== atLast[index]);
  if (changed.length > 0) {
    const shown = changed.slice(0, MAX_LISTED).map(({ path }) => `  ${path}`);
    return {
      problems: [
        {
          exitCode: 3,
          message: `these files no longer hold what job ${jobId} left there, for example after a merge:\n${shown.join("\n")}\nundo the job by hand with git`,
        },
      ],
    };
  }

  const parents = new Map<string, string | null>();
  for (const { start } of files) {
    if (!parents.has(start)) parents.set(start, await parentOf(repo, start));
  }
  const restore: Record<string, string | null> = {};
  const problems: OpProblem[] = [];
  const limit = pLimit(FILES_AT_ONCE);
  const before = await Promise.all(
    files.map(({ path, start }) =>
      limit(async () => {
        const base = parents.get(start) ?? null;
        return { path, base, bytes: base === null ? undefined : await readBlob(repo, base, path) };
      }),
    ),
  );
  for (const { path, base, bytes } of before) {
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
  const commits = own.map(({ commit }) => commit);
  const stranded = await strandedFiles(repo, jobId, history, { commits, restore });
  if (stranded !== undefined) {
    problems.push(stranded);
  }
  const base = await parentOf(repo, first.commit);
  return problems.length > 0
    ? { problems }
    : {
        plan: { jobId, commits, base, paths: files.map(({ path }) => path), restore },
        problems,
      };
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
  /** Where the lock of a running build is; without it, a running build isn't noticed. */
  readonly locksDir?: string;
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
  let op: string | undefined;
  if (existsSync(logFile)) {
    const parsed = parseJobLog(await readFile(logFile, "utf8"));
    const event = parsed.events.find((e) => e.type === "job_start");
    if (event?.type === "job_start") {
      start = event.rig;
      op = event.op;
    }
    if (!parsed.events.some((e) => e.type === "commit")) {
      const children = await childJobs(jobsDir, jobId);
      if (children !== undefined && (children.length === 0 || !UNDONE_TOGETHER.has(op ?? ""))) {
        throw new PipelineError(2, [parentRefusal(jobId, children)]);
      }
    }
    if (op === "build" && start?.uuid !== undefined && input.locksDir !== undefined) {
      const held = await lockHolder(buildLockPath(input.locksDir, start.uuid));
      if (held?.info?.jobId === jobId) {
        throw new PipelineError(3, [
          `build ${jobId} is still running; wait for it to finish or stop it, then undo it`,
        ]);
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

/**
 * The earlier build a build continued, when some of its commits still count. A chain of builds is
 * followed past those that have nothing left to undo.
 */
export async function earlierBuildToUndo(input: {
  readonly jobsDir: string;
  readonly jobId: string;
  readonly repo: Repo;
}): Promise<string | undefined> {
  const effective = effectiveHistory(await rigHistory(input.repo));
  const seen = new Set<string>();
  let id: string | undefined = input.jobId;
  while (id !== undefined && !seen.has(id)) {
    seen.add(id);
    const text: string = await readFile(jobLogPath(input.jobsDir, id), "utf8").catch(() => "");
    id = parseJobLog(text).events.flatMap((event) =>
      event.type === "build_plan" && event.continues !== undefined ? [event.continues] : [],
    )[0];
    const earlier = id;
    if (earlier && effective.some(({ parents }) => parents.includes(earlier))) return earlier;
  }
  return undefined;
}
