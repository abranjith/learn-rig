import { resolve } from "node:path";
import {
  type McpServerDefinition,
  REDACTED,
  type SourceRegistryEntry,
  type SourceRegistryEntryInput,
  sourceRegistrySchema,
} from "@learn-rig/contract/node";
import { resolveSourceFolder } from "@learn-rig/store";
import { UsageError } from "./errors.js";

/**
 * Builds source registry entries from what the user typed: shared by `rig sources add` and the
 * `rig new` interview (FEAT-005), so both validate and describe a source the same way.
 */

/** The `rig sources add` flags that describe an entry. */
export interface AddOptions {
  readonly local?: string;
  readonly mcpCommand?: string;
  readonly mcpUrl?: string;
  readonly arg: string[];
  readonly env: string[];
  readonly header: string[];
  readonly readTool: string[];
  readonly replace?: boolean;
}

export const collect = (value: string, previous: string[]) => [...previous, value];

export function parsePairs(values: readonly string[], flag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const value of values) {
    const eq = value.indexOf("=");
    if (eq <= 0) {
      throw new UsageError(`${flag} expects KEY=VALUE; got "${value}"`);
    }
    out[value.slice(0, eq)] = value.slice(eq + 1);
  }
  return out;
}

/** The real path of a local source folder; exit 2 when it is missing or not a folder. */
export async function localRoot(dir: string, cwd: string): Promise<string> {
  const path = resolve(cwd, dir);
  const folder = await resolveSourceFolder(path);
  if (folder.status === "missing") throw new UsageError(`--local: no such folder: ${path}`);
  if (folder.status === "not_a_folder")
    throw new UsageError(`--local: ${folder.root} is not a folder`);
  return folder.root;
}

/** The registry entry the flags describe (not yet validated against the registry schema). */
export async function buildEntry(id: string, options: AddOptions, cwd: string) {
  const chosen = [options.local, options.mcpCommand, options.mcpUrl].filter((v) => v !== undefined);
  if (chosen.length !== 1) {
    throw new UsageError(
      "give exactly one of --local <dir>, --mcp-command <program>, --mcp-url <url>",
    );
  }
  const addedAt = new Date().toISOString();
  if (options.local !== undefined) {
    const mcpOnly = [options.arg, options.env, options.header, options.readTool].some(
      (list) => list.length > 0,
    );
    if (mcpOnly) {
      throw new UsageError("--arg, --env, --header and --read-tool apply to MCP sources only");
    }
    return { type: "local", root: await localRoot(options.local, cwd), addedAt } as const;
  }
  let server: McpServerDefinition;
  if (options.mcpCommand !== undefined) {
    if (options.header.length > 0) {
      throw new UsageError("--header applies to --mcp-url only");
    }
    server = {
      transport: "stdio",
      id,
      command: options.mcpCommand,
      args: options.arg,
      env: parsePairs(options.env, "--env"),
    };
  } else {
    if (options.arg.length > 0 || options.env.length > 0) {
      throw new UsageError("--arg and --env apply to --mcp-command only");
    }
    server = {
      transport: "http",
      id,
      url: options.mcpUrl ?? "",
      headers: parsePairs(options.header, "--header"),
    };
  }
  return { type: "mcp", server, readTools: options.readTool, addedAt } as const;
}

/** One line about an entry; pass a redacted entry, as secret values are never shown. */
export function describeEntry(id: string, entry: SourceRegistryEntry): string {
  if (entry.type === "local") {
    return `${id}  local  ${entry.root}`;
  }
  const server = entry.server;
  const parts =
    server.transport === "stdio"
      ? [
          `stdio ${[server.command, ...server.args].join(" ")}`,
          ...Object.keys(server.env).map((key) => `env ${key}=${REDACTED}`),
        ]
      : [server.url, ...Object.keys(server.headers).map((key) => `header ${key}=${REDACTED}`)];
  if (entry.readTools.length > 0) {
    parts.push(`read tools: ${entry.readTools.join(", ")}`);
  }
  return `${id}  mcp  ${parts.join("  ")}`;
}

/** Checks an entry against the registry schema; exit 2 naming the field that is wrong. */
export function checkedEntry(id: string, input: SourceRegistryEntryInput): SourceRegistryEntry {
  const checked = sourceRegistrySchema.safeParse({ [id]: input });
  const entry = checked.data?.[id];
  if (entry === undefined) {
    const issue = checked.error?.issues[0];
    const field = (issue?.path ?? []).slice(1).join(".");
    throw new UsageError(
      `invalid source${field === "" ? "" : ` (${field})`}: ${issue?.message ?? "invalid"}`,
    );
  }
  return entry;
}
