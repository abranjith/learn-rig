import type { SourcePolicy } from "@learn-rig/contract";
import type { SourceRegistry } from "@learn-rig/contract/node";
import { readLocalSource } from "./read-local.js";
import { type McpSourceReader, openMcpSourceReader } from "./read-mcp.js";
import { readWebSource } from "./read-web.js";
import type { SourceReaders } from "./record.js";
import { readProblem } from "./types.js";

/** Source readers for one task; `close()` shuts down any MCP clients it opened. */
export interface TaskSourceReaders extends SourceReaders {
  close(): Promise<void>;
}

export interface SourceReaderSetup {
  /** The user's registry: the only place folders and servers come from (plan §6). */
  readonly registry: SourceRegistry;
  /** The rig's policy: a source the rig does not name is never read. */
  readonly policy: SourcePolicy;
  /** Sites the learner blocked: refused before they are contacted, also below an approved one. */
  readonly blocked: readonly string[];
  /** `learn-rig/<version>` for web reads and the MCP client name. */
  readonly userAgent: string;
  readonly clientVersion: string;
  readonly fetch?: typeof fetch;
  readonly signal?: AbortSignal;
}

/**
 * The readers the recorder uses (TASK-008): registered folders only, the policy's web domains
 * only and never a blocked site, and registered MCP servers only, with one MCP client per server per task.
 */
export function createSourceReaders(setup: SourceReaderSetup): TaskSourceReaders {
  const mcp = new Map<string, McpSourceReader>();
  return {
    async local(sourceId, path) {
      const entry = setup.registry[sourceId];
      if (!setup.policy.local.includes(sourceId) || entry?.type !== "local") {
        return readProblem(
          "not_allowed",
          `local source ${sourceId} is not in the rig's policy and your registry`,
        );
      }
      return readLocalSource(entry.root, path);
    },
    async web(url) {
      return readWebSource(url, {
        domains: setup.policy.web.domains,
        blocked: setup.blocked,
        userAgent: setup.userAgent,
        ...(setup.fetch === undefined ? {} : { fetch: setup.fetch }),
        ...(setup.signal === undefined ? {} : { signal: setup.signal }),
      });
    },
    async mcp(sourceId, tool, args) {
      const entry = setup.registry[sourceId];
      if (!setup.policy.mcp.includes(sourceId) || entry?.type !== "mcp") {
        return readProblem(
          "not_allowed",
          `MCP source ${sourceId} is not in the rig's policy and your registry`,
        );
      }
      let reader = mcp.get(sourceId);
      if (reader === undefined) {
        reader = openMcpSourceReader(
          { server: entry.server, readTools: entry.readTools },
          { clientVersion: setup.clientVersion, signal: setup.signal },
        );
        mcp.set(sourceId, reader);
      }
      return reader.read(tool, args);
    },
    async close() {
      await Promise.all([...mcp.values()].map((reader) => reader.close()));
      mcp.clear();
    },
  };
}
