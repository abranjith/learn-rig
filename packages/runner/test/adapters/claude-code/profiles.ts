import type { AgentPlatform, AgentRunSpec, AgentSandboxProfile } from "../../../src/agent/types.js";

/**
 * Representative run specs per op, built by hand to mirror plan §6. FEAT-004's profile builder
 * must produce equivalent profiles. Paths are placeholders, never a real home folder.
 */
export const PLACEHOLDER = {
  win32: { workspace: "C:\\stage", source: "D:\\sources\\notes", runDir: "C:\\tmp\\lr-run" },
  posix: { workspace: "/stage", source: "/sources/notes", runDir: "/tmp/lr-run" },
} as const;

export const SECRET = "mcp-secret-value-123";
export const PAGE_TOOL = {
  url: "http://127.0.0.1:49152/mcp",
  token: "page-tool-token-0123456789-0123456789-0123456789",
};
export const PROMPT = "write the word ok to out.txt";
export const SCHEMA = {
  type: "object",
  properties: { answer: { type: "string" } },
  required: ["answer"],
  additionalProperties: false,
};

const MCP: AgentSandboxProfile["mcpServers"][number] = {
  transport: "stdio",
  id: "docs-source",
  command: "docs-mcp",
  args: ["--port", "0"],
  env: { DOCS_TOKEN: SECRET },
};

export type OpCase =
  | "new"
  | "revise"
  | "author"
  | "assess"
  | "refresh"
  | "quiz"
  | "grade"
  | "research"
  | "research-notes";
export const OPS: readonly OpCase[] = [
  "new",
  "revise",
  "author",
  "assess",
  "refresh",
  "quiz",
  "grade",
  "research",
  "research-notes",
];

function profileFor(op: OpCase, platform: AgentPlatform): AgentSandboxProfile {
  const p = PLACEHOLDER[platform];
  const noTools: AgentSandboxProfile = {
    workspace: p.workspace,
    files: { read: false, write: false },
    localSources: [],
    web: { fetchDomains: [], search: false, open: false },
    mcpServers: [],
  };
  switch (op) {
    case "new":
    case "revise":
      return {
        ...noTools,
        files: { read: true, write: true },
        web: { fetchDomains: ["docs.example.com"], search: true, open: false },
      };
    case "author":
    case "assess":
    case "refresh":
      return {
        ...noTools,
        files: { read: true, write: true },
        localSources: [{ id: "notes", root: p.source }],
        web: {
          fetchDomains: ["docs.example.com", "example.org"],
          search: op !== "refresh",
          open: false,
        },
        mcpServers: [MCP],
      };
    case "quiz":
    case "grade":
      return noTools;
    case "research":
      return {
        ...noTools,
        files: { read: true, write: true },
        web: { fetchDomains: [], search: true, open: true },
      };
    // The learner's own sources, and nothing on the web.
    case "research-notes":
      return {
        ...noTools,
        files: { read: true, write: true },
        localSources: [{ id: "notes", root: p.source }],
        mcpServers: [MCP],
      };
  }
}

export function specFor(op: OpCase, platform: AgentPlatform): AgentRunSpec {
  const noTools = op === "quiz" || op === "grade";
  return {
    op: op === "research-notes" ? "research" : op,
    opVersion: "1.0.0",
    prompt: PROMPT,
    instructions: `placeholder skill text for ${op}`,
    profile: profileFor(op, platform),
    ...(noTools ? { outputSchema: SCHEMA } : {}),
    ...(op === "research" ? { pageTool: PAGE_TOOL } : {}),
    model: "haiku",
    maxBudgetUsd: 0.5,
  };
}
