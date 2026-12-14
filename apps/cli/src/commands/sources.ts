import { contentIdSchema } from "@learn-rig/contract";
import { redactRegistry, redactRegistryEntry } from "@learn-rig/contract/node";
import { readConfig, updateConfig } from "@learn-rig/store";
import type { Command } from "commander";
import { UsageError } from "../errors.js";
import { homeFor } from "../home.js";
import type { CliIo } from "../main.js";
import { discoverRigs } from "../rigs.js";
import {
  type AddOptions,
  buildEntry,
  checkedEntry,
  collect,
  describeEntry,
} from "../source-entry.js";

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
      const entry = checkedEntry(id, await buildEntry(id, options, io.cwd));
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
