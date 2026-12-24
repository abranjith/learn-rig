import { join } from "node:path";
import {
  countDiagnostics,
  type Diagnostic,
  formatPath,
  loadRig,
  RIG_MANIFEST_FILE,
  type Rig,
  type RigReader,
  type SourcePolicy,
  validateRig,
} from "@learn-rig/contract";
import { AgentPreflightError } from "../agent/adapter.js";
import type { AgentInfo } from "../agent/types.js";
import { inspectRepo, type Repo, type RepoHead } from "../git/repo.js";
import { createGitRefReader } from "../git/rig-at-ref.js";
import { capabilitiesOf, coursePolicy, effectivePolicy } from "../ops/access.js";
import type { AgentOpDefinition, OpCapabilities, OpDefinition } from "../ops/types.js";
import { buildSandboxProfile, sandboxPolicy } from "../profile/build-profile.js";
import type { PipelineProblem, RunnerEnv } from "./context.js";

/** What preflight learned, for the job (and the dry run) to use. */
export interface PreflightResult<Args> {
  /** The validated args; absent when they were invalid. */
  readonly args?: Args;
  readonly repo?: Repo;
  readonly head?: RepoHead;
  /** The rig at HEAD, when it is committed and loads. */
  readonly rig?: Rig;
  /** Reads the rig at HEAD; absent on an unborn branch. */
  readonly headReader?: RigReader;
  readonly agent?: AgentInfo;
  /** Empty when the job may run. */
  readonly problems: readonly PipelineProblem[];
}

const MAX_LISTED = 10;

function listDiagnostics(diagnostics: readonly Diagnostic[]): string {
  const errors = diagnostics.filter((d) => d.severity === "error");
  const lines = errors
    .slice(0, MAX_LISTED)
    .map((d) => `  ${d.file}${d.line === undefined ? "" : `:${d.line}`} ${d.code}: ${d.message}`);
  if (errors.length > MAX_LISTED) {
    lines.push(`  … and ${errors.length - MAX_LISTED} more`);
  }
  return lines.join("\n");
}

/**
 * Why this run can't get its sources: ids missing from the registry. An open run uses none of
 * them, but the course's later runs do, so its ids are checked all the same.
 */
export function sourceProblems<Args>(
  op: AgentOpDefinition<Args>,
  args: Args,
  rig: Rig | undefined,
  env: Pick<RunnerEnv, "registry" | "tmpDir" | "platform">,
): PipelineProblem[] {
  const course = coursePolicy(op, args, rig);
  const policy = effectivePolicy(op, { args, head: rig });
  if (course === undefined || policy === undefined) {
    return [];
  }
  const capabilities = capabilitiesOf(op, { args, head: rig });
  const build = (given: OpCapabilities, from: SourcePolicy) =>
    buildSandboxProfile(
      given,
      from,
      env.registry,
      join(env.tmpDir, "learn-rig-preflight"),
      env.platform,
    );
  const profile = capabilities.openWeb
    ? build({ ...capabilities, openWeb: false, sources: true }, course)
    : build(capabilities, sandboxPolicy(op, rig, policy));
  return "problems" in profile
    ? profile.problems.map(({ message }) => ({ exitCode: 3, message }))
    : [];
}

/**
 * Checks everything an op needs before it takes a lock (plan §7 "The op pipeline"): the args,
 * the repository, the committed rig (compatible, valid, approved when the op needs it), the
 * sandbox profile and the agent. It never stops at the first problem: all are returned.
 */
export async function preflight<Args>(
  op: OpDefinition<Args>,
  rigDir: string,
  rawArgs: unknown,
  env: RunnerEnv,
): Promise<PreflightResult<Args>> {
  const problems: PipelineProblem[] = [];
  let result: { -readonly [K in keyof PreflightResult<Args>]?: PreflightResult<Args>[K] } = {};

  const parsed = op.argsSchema.safeParse(rawArgs);
  if (parsed.success) {
    result.args = parsed.data;
  } else {
    for (const issue of parsed.error.issues) {
      const where =
        issue.path.length === 0 ? "" : `${formatPath(issue.path as (string | number)[])}: `;
      problems.push({
        exitCode: 2,
        message: `invalid ${op.name} arguments: ${where}${issue.message}`,
      });
    }
  }

  const inspection = await inspectRepo(rigDir, env.gitEnv === undefined ? {} : { env: env.gitEnv });
  for (const problem of inspection.problems) {
    problems.push({ exitCode: 3, message: problem.message, code: problem.code });
  }
  if (inspection.repo !== undefined) {
    result.repo = inspection.repo;
  }
  if (inspection.head !== undefined) {
    result.head = inspection.head;
  }

  const repo = inspection.repo;
  const commit = inspection.head?.commit ?? null;
  // An op that creates the rig (FEAT-005) expects no commits, or no rig at HEAD.
  const rigAbsent = async (reader: RigReader) =>
    op.createsRig === true &&
    !(await reader.list()).files.some((file) => file.path === RIG_MANIFEST_FILE);
  if (repo !== undefined && commit !== null) {
    const reader = createGitRefReader({ repoRoot: repo.repoRoot, rigPath: repo.rigPath, commit });
    result.headReader = reader;
    const loaded = (await rigAbsent(reader)) ? undefined : await loadRig(reader);
    if (loaded === undefined) {
      // Nothing committed for this rig yet: expected for an op that creates it.
    } else if (loaded.compatibility === "incompatible") {
      problems.push({
        exitCode: 3,
        message:
          "the rig needs a newer learn-rig (its contract or kind versions are not supported); update learn-rig",
      });
    } else if (loaded.rig !== undefined) {
      result.rig = loaded.rig;
      const diagnostics = [...loaded.diagnostics, ...validateRig(loaded.rig)];
      const { errors } = countDiagnostics(diagnostics);
      if (errors > 0 && op.requiresValidHead !== false) {
        problems.push({
          exitCode: 2,
          message: `the committed rig has ${errors} error${errors === 1 ? "" : "s"}; fix ${errors === 1 ? "it" : "them"} first (see \`rig validate ${rigDir}\`):\n${listDiagnostics(diagnostics)}`,
        });
      }
    } else if (op.requiresValidHead !== false) {
      problems.push({
        exitCode: 2,
        message: `the committed rig cannot be loaded; fix it first (see \`rig validate ${rigDir}\`):\n${listDiagnostics(loaded.diagnostics)}`,
      });
    }
  } else if (repo !== undefined && op.requiresValidHead !== false && op.createsRig !== true) {
    problems.push({
      exitCode: 3,
      message: "the repository has no commits yet; commit the rig before running an op on it",
    });
  }

  const rig = result.rig;
  if (result.args !== undefined && op.checkArgs !== undefined) {
    for (const message of op.checkArgs(result.args, rig)) {
      problems.push({ exitCode: 2, message });
    }
  }
  if (result.args !== undefined && repo !== undefined && op.checkRepo !== undefined) {
    problems.push(...(await op.checkRepo({ args: result.args, repo, rig })));
  }
  if (op.requiresApproved && rig !== undefined && rig.curriculum?.status !== "approved") {
    problems.push({
      exitCode: 3,
      message: "the curriculum is not approved yet; review it and run `rig approve` first",
    });
  }

  if (op.mode === "agent" && !(result.args !== undefined && op.runsWithoutAgent?.(result.args))) {
    if (result.args !== undefined) {
      problems.push(...sourceProblems(op, result.args, rig, env));
    }
    if (env.adapter === undefined) {
      problems.push({
        exitCode: 3,
        message: "no agent is configured; set one with `rig config set agent <id>`",
      });
    } else {
      try {
        result.agent = await env.adapter.preflight();
      } catch (cause) {
        if (!(cause instanceof AgentPreflightError)) {
          throw cause;
        }
        problems.push({ exitCode: 3, message: cause.message });
      }
    }
  }

  result = { ...result, problems };
  return result as PreflightResult<Args>;
}
