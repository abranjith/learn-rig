import { realpath, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { contentIdSchema } from "@learn-rig/contract";
import {
  type McpServerDefinition,
  REDACTED,
  redactRegistry,
  redactRegistryEntry,
  type SourceRegistryEntry,
  type SourceRegistryEntryInput,
  sourceRegistrySchema,
} from "@learn-rig/contract/node";
import { readConfig, updateConfig } from "@learn-rig/store";
import type { Command } from "commander";
import { UsageError } from "../errors.js";
import { homeFor } from "../home.js";
import type { CliIo } from "../main.js";
import { discoverRigs } from "../rigs.js";

interface AddOptions {
  readonly local?: string;
  readonly mcpCommand?: string;
  readonly mcpUrl?: string;
  readonly arg: string[];
  readonly env: string[];
  readonly header: string[];
  readonly readTool: string[];
  readonly replace?: boolean;
}

const collect = (value: string, previous: string[]) => [...previous, value];

function parsePairs(values: readonly string[], flag: string): Record<string, string> {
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

async function localRoot(dir: string, cwd: string): Promise<string> {
  const path = resolve(cwd, dir);
  let real: string;
  try {
    real = await realpath(path);
  } catch {
    throw new UsageError(`--local: no such folder: ${path}`);
  }
  if (!(await stat(real)).isDirectory()) {
    throw new UsageError(`--local: ${real} is not a folder`);
  }
  return real;
}

async function buildEntry(id: string, options: AddOptions, cwd: string) {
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

function describeEntry(id: string, entry: SourceRegistryEntry): string {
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

/** Registers `rig sources add|list|remove`: the user's source registry (plan §4, §6). */
export function registerSources(program: Command, io: CliIo): void {
  const sources = program
    .command("sources")
    .description("manage the folders and MCP servers your rigs may use as sources");

  sources
    .command("add")
    .description("register a source under an id that rigs name in their source policy")
    .argument("<id>", "source id (lowercase words joined by hyphens)")
    .option("--local <dir>", "a folder of your own notes or documents")
    .option("--mcp-command <program>", "an MCP server started as a program (stdio)")
    .option("--mcp-url <url>", "an MCP server reached over HTTP (https, or http to localhost)")
    .option("--arg <arg>", "argument for --mcp-command (repeatable)", collect, [])
    .option("--env <KEY=VALUE>", "environment variable for --mcp-command (repeatable)", collect, [])
    .option("--header <KEY=VALUE>", "HTTP header for --mcp-url (repeatable)", collect, [])
    .option(
      "--read-tool <name>",
      "an MCP tool that only reads, so learn-rig may call it again to record a source (repeatable)",
      collect,
      [],
    )
    .option("--replace", "replace an existing source with the same id")
    .action(async (id: string, options: AddOptions) => {
      if (!contentIdSchema.safeParse(id).success) {
        throw new UsageError(
          `"${id}" is not a valid source id: use lowercase letters and digits joined by single hyphens`,
        );
      }
      const { home } = await homeFor(io);
      const input: SourceRegistryEntryInput = await buildEntry(id, options, io.cwd);
      const checked = sourceRegistrySchema.safeParse({ [id]: input });
      const entry = checked.data?.[id];
      if (entry === undefined) {
        const issue = checked.error?.issues[0];
        const field = (issue?.path ?? []).slice(1).join(".");
        throw new UsageError(
          `invalid source${field === "" ? "" : ` (${field})`}: ${issue?.message ?? "invalid"}`,
        );
      }
      let exists = false;
      const saved = await updateConfig(home.path, (config) => {
        exists = Object.hasOwn(config.sources, id);
        if (exists && options.replace !== true) {
          throw new UsageError(
            `a source named "${id}" already exists; pass --replace to change it`,
          );
        }
        return { ...config, sources: { ...config.sources, [id]: entry } };
      });
      const stored = saved.sources[id];
      if (stored !== undefined) {
        io.stdout.write(
          `${exists ? "replaced" : "added"} ${describeEntry(id, redactRegistryEntry(stored))}\n`,
        );
      }
    });

  sources
    .command("list")
    .description("list registered sources (secret values are never shown)")
    .option("--json", "print JSON")
    .action(async (options: { json?: boolean }) => {
      const { home } = await homeFor(io);
      const registry = redactRegistry((await readConfig(home.path)).sources);
      if (options.json === true) {
        io.stdout.write(`${JSON.stringify(registry, null, 2)}\n`);
        return;
      }
      const ids = Object.keys(registry).sort();
      if (ids.length === 0) {
        io.stdout.write(
          "no sources registered; add one with `rig sources add <id> --local <dir>`\n",
        );
        return;
      }
      for (const id of ids) {
        const entry = registry[id];
        if (entry !== undefined) {
          io.stdout.write(`${describeEntry(id, entry)}\n`);
        }
      }
    });

  sources
    .command("remove")
    .description("remove a registered source")
    .argument("<id>", "source id")
    .action(async (id: string) => {
      const ctx = await homeFor(io);
      await updateConfig(ctx.home.path, (config) => {
        if (!Object.hasOwn(config.sources, id)) {
          throw new UsageError(`no source named "${id}"`);
        }
        const { [id]: _removed, ...rest } = config.sources;
        return { ...config, sources: rest };
      });
      io.stdout.write(`removed ${id}\n`);
      const { rigs } = await discoverRigs(ctx, await readConfig(ctx.home.path));
      for (const rig of rigs) {
        const policy = rig.manifest?.sourcePolicy;
        if (policy !== undefined && (policy.local.includes(id) || policy.mcp.includes(id))) {
          io.stderr.write(
            `warning: rig ${rig.manifest?.id ?? rig.path} (${rig.path}) names source "${id}" in its source policy; its ops will stop until you add it again\n`,
          );
        }
      }
    });
}
