import { z } from "zod";
import { contentIdSchema, timestampSchema } from "../ids.js";
import { isAbsoluteFor, isUncPath, type PathPlatform, toPathPlatform } from "./paths.js";

/**
 * The user's source registry (plan §4, §6): the folders and MCP servers behind the source ids a
 * rig's policy names. Only the user adds entries; nothing in a rig can. Lives in `config.json`.
 */

/** A program for a stdio MCP server: an absolute path or a bare program name. */
const commandSchema = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (value) =>
      /^[A-Za-z0-9._+-]+$/.test(value) && !value.startsWith("-")
        ? true
        : isAbsoluteFor("posix", value) || isAbsoluteFor("win32", value),
    { message: "command must be an absolute path or a bare program name" },
  );

const stringMapSchema = z.record(z.string(), z.string());

/** An http MCP server url: `https:`, or plain `http:` to the loopback host only. */
const mcpUrlSchema = z
  .string()
  .max(2048)
  .refine(
    (value) => {
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        return false;
      }
      if (url.username !== "" || url.password !== "") {
        return false;
      }
      if (url.protocol === "https:") {
        return true;
      }
      return url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
    },
    { message: "url must be https, or http to 127.0.0.1 or localhost" },
  );

/** A user-owned MCP server entry from the source registry (plan §4). */
export const mcpServerDefinitionSchema = z.discriminatedUnion("transport", [
  z.strictObject({
    transport: z.literal("stdio"),
    id: contentIdSchema,
    command: commandSchema,
    args: z.array(z.string().max(4096)).default([]),
    env: stringMapSchema.default({}),
  }),
  z.strictObject({
    transport: z.literal("http"),
    id: contentIdSchema,
    url: mcpUrlSchema,
    headers: stringMapSchema.default({}),
  }),
]);
export type McpServerDefinition = z.infer<typeof mcpServerDefinitionSchema>;

/** An MCP tool name as the server lists it. */
const toolNameSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._/-]+$/, {
    message: "tool name must be letters, digits, `.`, `_`, `/`, `-`",
  });

function localRootSchema(platform: PathPlatform) {
  return z
    .string()
    .min(1)
    .max(4096)
    .superRefine((value, ctx) => {
      if (platform === "win32" && isUncPath(value)) {
        ctx.addIssue({ code: "custom", message: "root must be a drive-letter path, not UNC" });
      } else if (!isAbsoluteFor(platform, value)) {
        ctx.addIssue({ code: "custom", message: "root must be an absolute, normalized path" });
      }
    });
}

/** One registry entry, for the given platform's path rules. */
export function sourceRegistryEntrySchemaFor(platform: PathPlatform) {
  return z.discriminatedUnion("type", [
    z.strictObject({
      type: z.literal("local"),
      root: localRootSchema(platform),
      addedAt: timestampSchema,
    }),
    z.strictObject({
      type: z.literal("mcp"),
      server: mcpServerDefinitionSchema,
      readTools: z.array(toolNameSchema).default([]),
      addedAt: timestampSchema,
    }),
  ]);
}

/** The whole registry (id → entry), for the given platform. An mcp entry's server id is its key. */
export function sourceRegistrySchemaFor(platform: PathPlatform) {
  return z
    .record(contentIdSchema, sourceRegistryEntrySchemaFor(platform))
    .superRefine((registry, ctx) => {
      for (const [id, entry] of Object.entries(registry)) {
        if (entry.type === "mcp" && entry.server.id !== id) {
          ctx.addIssue({
            code: "custom",
            path: [id, "server", "id"],
            message: `server id \`${entry.server.id}\` must equal the registry key \`${id}\``,
          });
        }
      }
    });
}

/** Entry and registry schemas for the current OS. */
export const sourceRegistryEntrySchema = sourceRegistryEntrySchemaFor(
  toPathPlatform(process.platform),
);
export const sourceRegistrySchema = sourceRegistrySchemaFor(toPathPlatform(process.platform));

export type SourceRegistryEntry = z.infer<typeof sourceRegistryEntrySchema>;
export type SourceRegistryEntryInput = z.input<typeof sourceRegistryEntrySchema>;
export type SourceRegistry = Readonly<Record<string, SourceRegistryEntry>>;

/** Shown instead of a secret value. */
export const REDACTED = "<redacted>";

function redactValues(map: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.keys(map).map((key) => [key, REDACTED]));
}

/** An MCP server definition with its env and header values replaced by `<redacted>`. */
export function redactMcpServer(server: McpServerDefinition): McpServerDefinition {
  return server.transport === "stdio"
    ? { ...server, env: redactValues(server.env) }
    : { ...server, headers: redactValues(server.headers) };
}

/** A registry entry safe to print: env and header values become `<redacted>`. */
export function redactRegistryEntry(entry: SourceRegistryEntry): SourceRegistryEntry {
  return entry.type === "mcp" ? { ...entry, server: redactMcpServer(entry.server) } : entry;
}

/** The whole registry, redacted. */
export function redactRegistry(registry: SourceRegistry): Record<string, SourceRegistryEntry> {
  return Object.fromEntries(
    Object.entries(registry).map(([id, entry]) => [id, redactRegistryEntry(entry)]),
  );
}
