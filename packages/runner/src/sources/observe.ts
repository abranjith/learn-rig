import { posix, win32 } from "node:path";
import { isSameOrInside, normalizeAbsolute } from "@learn-rig/contract/node";
import type {
  AgentEvent,
  AgentPlatform,
  AgentSandboxProfile,
  AgentToolRef,
} from "../agent/types.js";
import type { ObservedRead } from "./types.js";

/**
 * Turns an agent run's events into the reads it really made (plan §7 "Sources are recorded by
 * the runner"). Only a tool call whose result arrived, without error and without denial, counts.
 * The tool result's content is never used: the recorder reads each source again itself.
 */

/** Why a successful tool call is not a source read. */
export type IgnoredReason =
  | "not_a_source"
  | "workspace"
  | "outside_sources"
  | "not_https"
  | "no_target";

export interface IgnoredCall {
  readonly toolCallId: string;
  readonly tool: AgentToolRef["kind"];
  readonly reason: IgnoredReason;
}

export interface ObserveResult {
  readonly reads: readonly ObservedRead[];
  readonly ignored: readonly IgnoredCall[];
}

/** An https url without its fragment, or undefined when it is not one. */
export function normalizeSourceUrl(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") {
    return undefined;
  }
  url.hash = "";
  return url.href;
}

/** A rig-source-relative path with forward slashes and no `.` segments. */
export function normalizeSourcePath(path: string): string {
  return posix.normalize(path.replaceAll("\\", "/")).replace(/^(\.\/)+/, "");
}

function localRead(
  path: string | undefined,
  profile: AgentSandboxProfile,
  platform: AgentPlatform,
): ObservedRead | IgnoredReason {
  const absolute = path === undefined ? undefined : normalizeAbsolute(platform, path);
  if (absolute === undefined) {
    return "no_target";
  }
  // The most specific root wins when roots nest.
  let best: { id: string; root: string } | undefined;
  for (const source of profile.localSources) {
    const root = normalizeAbsolute(platform, source.root);
    if (
      root !== undefined &&
      isSameOrInside(platform, absolute, root) &&
      (best === undefined || root.length > best.root.length)
    ) {
      best = { id: source.id, root };
    }
  }
  if (best !== undefined) {
    const lib = platform === "win32" ? win32 : posix;
    const relative = normalizeSourcePath(lib.relative(best.root, absolute));
    return relative === "" || relative === "."
      ? "no_target"
      : { kind: "local", sourceId: best.id, path: relative };
  }
  const workspace = normalizeAbsolute(platform, profile.workspace);
  return workspace !== undefined && isSameOrInside(platform, absolute, workspace)
    ? "workspace"
    : "outside_sources";
}

/** The source reads in a run's events, in call order, and the successful calls that were not. */
export function observeReads(
  events: readonly AgentEvent[],
  profile: AgentSandboxProfile,
  platform: AgentPlatform,
  pages?: ReadonlyMap<string, string>,
): ObserveResult {
  const calls = new Map<string, Extract<AgentEvent, { type: "tool_call" }>>();
  const denied = new Set<string>();
  const succeeded: string[] = [];
  for (const event of events) {
    if (event.type === "tool_call") {
      calls.set(event.id, event);
    } else if (event.type === "tool_result") {
      if (event.denied) {
        denied.add(event.id);
      } else if (!event.isError) {
        succeeded.push(event.id);
      }
    } else if (event.type === "done") {
      for (const denial of event.denials) {
        denied.add(denial.toolCallId);
      }
    }
  }
  const reads: ObservedRead[] = [];
  const ignored: IgnoredCall[] = [];
  for (const id of succeeded) {
    const call = calls.get(id);
    if (call === undefined || denied.has(id)) {
      continue;
    }
    const tool = call.tool;
    let read: ObservedRead | IgnoredReason;
    switch (tool.kind) {
      case "file_read": {
        const lib = platform === "win32" ? win32 : posix;
        const path =
          tool.path && pages
            ? lib
                .relative(profile.workspace, lib.resolve(profile.workspace, tool.path))
                .split(lib.sep)
                .join("/")
            : "";
        const url = pages?.get(path);
        read = url ? { kind: "web", url } : localRead(tool.path, profile, platform);
        break;
      }
      case "web_fetch": {
        const url = pages || tool.url === undefined ? undefined : normalizeSourceUrl(tool.url);
        read = url === undefined ? "not_https" : { kind: "web", url };
        break;
      }
      case "mcp":
        read = { kind: "mcp", sourceId: tool.server, tool: tool.tool, args: call.input ?? {} };
        break;
      default:
        read = "not_a_source";
    }
    if (typeof read === "string") {
      ignored.push({ toolCallId: id, tool: tool.kind, reason: read });
    } else {
      reads.push(read);
    }
  }
  return { reads, ignored };
}
