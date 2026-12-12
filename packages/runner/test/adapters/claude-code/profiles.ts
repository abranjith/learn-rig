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

export type OpCase = "new" | "revise" | "author" | "assess" | "refresh" | "quiz" | "grade";
export const OPS: readonly OpCase[] = [
  "new",
  "revise",
  "author",
  "assess",
  "refresh",
  "quiz",
  "grade",
];

function profileFor(op: OpCase, platform: AgentPlatform): AgentSandboxProfile {
  const p = PLACEHOLDER[platform];
  const noTools: AgentSandboxProfile = {
    workspace: p.workspace,
    files: { read: false, write: false },
    localSources: [],
    web: { fetchDomains: [], search: false },
    mcpServers: [],
  };
  switch (op) {
    case "new":
    case "revise":
      return {
        ...noTools,
        files: { read: true, write: true },
        web: { fetchDomains: ["docs.example.com"], search: true },
      };
    case "author":
    case "assess":
    case "refresh":
      return {
        ...noTools,
        files: { read: true, write: true },
        localSources: [{ id: "notes", root: p.source }],
        web: { fetchDomains: ["docs.example.com", "example.org"], search: op !== "refresh" },
        mcpServers: [MCP],
      };
    case "quiz":
    case "grade":
      return noTools;
  }
}

export function specFor(op: OpCase, platform: AgentPlatform): AgentRunSpec {
  const noTools = op === "quiz" || op === "grade";
  return {
    op,
    opVersion: "1.0.0",
    prompt: PROMPT,
    instructions: `placeholder skill text for ${op}`,
    profile: profileFor(op, platform),
    ...(noTools ? { outputSchema: SCHEMA } : {}),
    model: "haiku",
    maxBudgetUsd: 0.5,
  };
}
