import { courseWebAccess, hostAllowed, type Rig, type SourcePolicy } from "@learn-rig/contract";
import type { SourceRegistry } from "@learn-rig/contract/node";
import { validateProfile } from "../agent/profile.js";
import type { AgentPlatform, AgentSandboxProfile } from "../agent/types.js";
import type { OpCapabilities } from "../ops/types.js";

/** A source the rig's policy names but the user's registry cannot provide (exit 3). */
export interface SourceProblem {
  readonly code: "source_missing" | "source_type_mismatch";
  readonly id: string;
  /** How the policy lists it. */
  readonly listedAs: "local" | "mcp";
  readonly message: string;
}

export type ProfileResult =
  | { readonly profile: AgentSandboxProfile }
  | { readonly problems: readonly SourceProblem[] };

/** The profile came out invalid although its inputs were checked: a runner bug (exit 1). */
export class ProfileBuildError extends Error {
  override readonly name = "ProfileBuildError";
}

function addCommand(id: string, kind: "local" | "mcp"): string {
  return kind === "local"
    ? `rig sources add ${id} --local <folder>`
    : `rig sources add ${id} --mcp-command <program> (or --mcp-url <url>)`;
}

/** The message for a source id that is not in the user's registry (preflight and `rig new`). */
export function missingSourceMessage(id: string, kind: "local" | "mcp"): string {
  return `the rig's source policy names the ${kind} source "${id}", which is not in your source registry; add it with \`${addCommand(id, kind)}\``;
}

/**
 * Builds an agent's sandbox profile (plan §6): only from the op's capabilities, the rig's source
 * policy (ids and domains) and the user's source registry. A rig can name sources but never
 * choose a program, folder or server. An open-web op gets none of the rig's or the user's
 * sources, whatever the policy names. No run contacts `deniedDomains`. Pure.
 */
export function buildSandboxProfile(
  capabilities: OpCapabilities,
  policy: SourcePolicy,
  registry: SourceRegistry,
  workspace: string,
  platform: AgentPlatform,
  options: { readonly deniedDomains?: readonly string[] } = {},
): ProfileResult {
  if (capabilities.openWeb && capabilities.sources) {
    throw new ProfileBuildError("an op can't combine the open web with the rig's own sources");
  }
  const problems: SourceProblem[] = [];
  const localSources: AgentSandboxProfile["localSources"] = [];
  const mcpServers: AgentSandboxProfile["mcpServers"] = [];
  if (capabilities.sources) {
    for (const [kind, ids] of [
      ["local", policy.local],
      ["mcp", policy.mcp],
    ] as const) {
      for (const id of ids) {
        const entry = Object.hasOwn(registry, id) ? registry[id] : undefined;
        if (entry === undefined) {
          problems.push({
            code: "source_missing",
            id,
            listedAs: kind,
            message: missingSourceMessage(id, kind),
          });
        } else if (entry.type !== kind) {
          problems.push({
            code: "source_type_mismatch",
            id,
            listedAs: kind,
            message: `the rig lists "${id}" as a ${kind} source, but your registry has it as a ${entry.type} source; fix the rig's policy or run \`${addCommand(id, kind)} --replace\``,
          });
        } else if (entry.type === "local") {
          localSources.push({ id, root: entry.root });
        } else if (entry.type === "mcp") {
          mcpServers.push(entry.server);
        }
      }
    }
  }
  if (problems.length > 0) {
    return { problems };
  }
  const denied = [...new Set(options.deniedDomains)];
  const profile: AgentSandboxProfile = {
    workspace,
    files: { read: capabilities.files.read, write: capabilities.files.write },
    localSources,
    web: {
      fetchDomains: capabilities.sources
        ? policy.web.domains.filter((domain) => !hostAllowed(domain, denied))
        : [],
      search: capabilities.openWeb || (capabilities.webSearch && policy.web.search),
      open: capabilities.openWeb,
      ...(denied.length === 0 ? {} : { deniedDomains: denied }),
    },
    mcpServers,
  };
  const invalid = validateProfile(profile, platform);
  if (invalid.length > 0) {
    throw new ProfileBuildError(`the sandbox profile is invalid: ${invalid.join("; ")}`);
  }
  return { profile };
}

/** Narrow agent permissions only. The runner still checks pages under the full policy. */
export function sandboxPolicy(
  op: { name: string; capabilities: OpCapabilities },
  rig: Rig | undefined,
  policy: SourcePolicy,
): SourcePolicy {
  if (op.name === "revise" && op.capabilities.sources)
    return { ...policy, web: { ...policy.web, domains: [], search: false } };
  if (
    !op.capabilities.sources ||
    ["new", "research"].includes(op.name) ||
    !rig ||
    courseWebAccess(rig) === "live"
  )
    return policy;
  return { ...policy, web: { ...policy.web, domains: [], search: false } };
}
