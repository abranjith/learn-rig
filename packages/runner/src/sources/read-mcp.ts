import type { McpServerDefinition } from "@learn-rig/contract/node";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { MAX_SOURCE_BYTES, type ReadResult, readProblem } from "./types.js";

/** How long one MCP request may take, in milliseconds. */
export const MCP_TIMEOUT_MS = 30_000;

export interface McpSourceEntry {
  readonly server: McpServerDefinition;
  /** Tools the user said only read (`rig sources add --read-tool`), D6. */
  readonly readTools: readonly string[];
}

export interface McpSourceReader {
  read(tool: string, args: Record<string, unknown>): Promise<ReadResult>;
  close(): Promise<void>;
}

export interface McpReaderOptions {
  readonly clientVersion: string;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly signal?: AbortSignal | undefined;
}

interface ToolInfo {
  readonly name: string;
  readonly readOnly: boolean;
}

function transportFor(server: McpServerDefinition): Transport {
  if (server.transport === "stdio") {
    return new StdioClientTransport({
      command: server.command,
      args: [...server.args],
      env: { ...getDefaultEnvironment(), ...server.env },
      stderr: "ignore",
    });
  }
  return new StreamableHTTPClientTransport(new URL(server.url), {
    requestInit: { headers: { ...server.headers } },
  });
}

/**
 * Replays MCP source reads (FEAT-004 D6). The client connects on first use, once per server;
 * a tool is called only when the user listed it in `readTools` or the server marks it
 * `readOnlyHint: true`, since replaying a tool that changes things could do harm.
 */
export function openMcpSourceReader(
  entry: McpSourceEntry,
  options: McpReaderOptions,
): McpSourceReader {
  const timeout = options.timeoutMs ?? MCP_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_SOURCE_BYTES;
  const request = { timeout, ...(options.signal === undefined ? {} : { signal: options.signal }) };
  let client: Client | undefined;
  let tools: Promise<Map<string, ToolInfo>> | undefined;

  const connect = (): Promise<Map<string, ToolInfo>> => {
    tools ??= (async () => {
      client = new Client({ name: "learn-rig", version: options.clientVersion });
      await client.connect(transportFor(entry.server), request);
      const out = new Map<string, ToolInfo>();
      let cursor: string | undefined;
      do {
        const page = await client.listTools(cursor === undefined ? {} : { cursor }, request);
        for (const tool of page.tools) {
          out.set(tool.name, {
            name: tool.name,
            readOnly: tool.annotations?.readOnlyHint === true,
          });
        }
        cursor = page.nextCursor;
      } while (cursor !== undefined);
      return out;
    })();
    return tools;
  };

  return {
    async read(name, args) {
      const id = entry.server.id;
      let listed: Map<string, ToolInfo>;
      try {
        listed = await connect();
      } catch (cause) {
        return readProblem(
          "failed",
          `MCP source ${id} cannot be reached: ${(cause as Error).message}`,
        );
      }
      const tool = listed.get(name);
      if (tool === undefined) {
        return readProblem("not_found", `MCP source ${id} has no tool ${name}`);
      }
      if (!entry.readTools.includes(name) && !tool.readOnly) {
        return readProblem(
          "not_read_only",
          `${name} on MCP source ${id} is not marked read-only; if it only reads, list it with \`rig sources add ${id} --read-tool ${name} --replace …\``,
        );
      }
      try {
        const result = await client?.callTool({ name, arguments: args }, undefined, request);
        if (result === undefined) {
          return readProblem("failed", `MCP source ${id} is not connected`);
        }
        const blocks = Array.isArray(result.content) ? result.content : [];
        const text = blocks
          .filter((block): block is { type: "text"; text: string } => block?.type === "text")
          .map((block) => block.text)
          .join("\n");
        if (result.isError === true) {
          return readProblem(
            "tool_error",
            `${name} on MCP source ${id} failed: ${text.slice(0, 500)}`,
          );
        }
        if (text === "") {
          return readProblem("not_text", `${name} on MCP source ${id} returned no text`);
        }
        if (Buffer.byteLength(text, "utf8") > maxBytes) {
          return readProblem(
            "too_large",
            `${name} on MCP source ${id} returned more than ${maxBytes} bytes`,
          );
        }
        return { text };
      } catch (cause) {
        return readProblem(
          "failed",
          `${name} on MCP source ${id} failed: ${(cause as Error).message}`,
        );
      }
    },
    async close() {
      await client?.close().catch(() => undefined);
    },
  };
}
