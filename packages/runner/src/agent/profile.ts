import type { z } from "zod";
import {
  type AgentPlatform,
  type AgentRunSpec,
  type AgentSandboxProfile,
  agentRunSpecSchema,
  agentSandboxProfileSchema,
  isAbsoluteFor,
  isSameOrInside,
  isUncPath,
} from "./types.js";

function formatIssues(error: z.ZodError, prefix = ""): string[] {
  return error.issues.map((issue) => {
    const path = [prefix, ...issue.path.map(String)].filter((part) => part !== "").join(".");
    return path === "" ? issue.message : `${path}: ${issue.message}`;
  });
}

function pathProblem(platform: AgentPlatform, field: string, path: string): string | undefined {
  if (isAbsoluteFor(platform, path)) {
    return undefined;
  }
  if (platform === "win32" && isUncPath(path)) {
    return `${field}: must be a drive-letter path, not a UNC path`;
  }
  return `${field}: must be an absolute, normalized ${platform === "win32" ? "Windows" : "POSIX"} path`;
}

/** The §2 constraints the schema can't check without knowing the platform. */
function platformProblems(profile: AgentSandboxProfile, platform: AgentPlatform): string[] {
  const problems: string[] = [];
  const workspaceProblem = pathProblem(platform, "workspace", profile.workspace);
  if (workspaceProblem !== undefined) {
    problems.push(workspaceProblem);
  }
  profile.localSources.forEach((source, index) => {
    const field = `localSources.${index}.root`;
    const rootProblem = pathProblem(platform, field, source.root);
    if (rootProblem !== undefined) {
      problems.push(rootProblem);
      return;
    }
    if (workspaceProblem !== undefined) {
      return;
    }
    if (isSameOrInside(platform, source.root, profile.workspace)) {
      problems.push(
        `${field}: local source \`${source.id}\` must not be or lie inside the workspace`,
      );
    } else if (isSameOrInside(platform, profile.workspace, source.root)) {
      problems.push(`${field}: the workspace must not lie inside local source \`${source.id}\``);
    }
  });
  return problems;
}

/**
 * Checks a sandbox profile: the schema (strict, so no unknown capability such as `shell`),
 * unique ids and domains, absolute normalized paths for the platform, and that local sources
 * and the workspace never contain each other. Returns problems; empty means valid.
 */
export function validateProfile(profile: unknown, platform: AgentPlatform): string[] {
  const parsed = agentSandboxProfileSchema.safeParse(profile);
  if (!parsed.success) {
    return formatIssues(parsed.error);
  }
  return platformProblems(parsed.data, platform);
}

export type RunSpecValidation =
  | { readonly ok: true; readonly spec: AgentRunSpec }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * Validates a whole run spec, including its profile's platform rules. To `describe` an open-web
 * run (a dry run), no page tool has to be running.
 */
export function validateRunSpec(
  spec: unknown,
  platform: AgentPlatform,
  purpose: "run" | "describe" = "run",
): RunSpecValidation {
  const parsed = agentRunSpecSchema.safeParse(spec);
  if (!parsed.success) {
    return { ok: false, problems: formatIssues(parsed.error) };
  }
  const problems = platformProblems(parsed.data.profile, platform).map(
    (problem) => `profile.${problem}`,
  );
  if (purpose === "run" && parsed.data.profile.web.open && parsed.data.pageTool === undefined) {
    problems.push("pageTool: an open-web run needs a running page tool");
  }
  return problems.length === 0 ? { ok: true, spec: parsed.data } : { ok: false, problems };
}

/** The no-tools profile used by `grade` and `quiz` (plan §6): everything off. */
export function NO_TOOLS(workspace: string): AgentSandboxProfile {
  return {
    workspace,
    files: { read: false, write: false },
    localSources: [],
    web: { fetchDomains: [], search: false, open: false },
    mcpServers: [],
  };
}

/** True when the profile grants no capability at all. */
export function isNoToolsProfile(profile: AgentSandboxProfile): boolean {
  return (
    !profile.files.read &&
    !profile.files.write &&
    profile.localSources.length === 0 &&
    profile.web.fetchDomains.length === 0 &&
    !profile.web.search &&
    !profile.web.open &&
    profile.mcpServers.length === 0
  );
}
