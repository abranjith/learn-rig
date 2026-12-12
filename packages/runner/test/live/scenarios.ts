import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NO_TOOLS } from "../../src/agent/profile.js";
import type { AgentRunSpec, AgentSandboxProfile } from "../../src/agent/types.js";

/**
 * Live scenarios shared by `test/live/claude-code.live.test.ts` and
 * `scripts/record-claude-fixtures.ts`. Prompts are neutral; each run uses a cheap model and a
 * small budget.
 */
export const LIVE_MODEL = process.env.LEARN_RIG_LIVE_MODEL ?? "haiku";
export const LIVE_BUDGET_USD = 0.1;
export const MCP_ECHO = fileURLToPath(new URL("../fixtures/mcp-echo.mjs", import.meta.url));

/** A temp area: `ws` (workspace), `src` (a local source root), `outside` (never allowed). */
export function createArea(prefix = "lr-live-") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const area = {
    root,
    workspace: join(root, "ws"),
    source: join(root, "src"),
    outside: join(root, "outside"),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
  for (const dir of [area.workspace, area.source, area.outside]) {
    mkdirSync(dir);
  }
  return area;
}
export type LiveArea = ReturnType<typeof createArea>;

function spec(
  op: string,
  prompt: string,
  profile: AgentSandboxProfile,
  extra: Partial<AgentRunSpec> = {},
): AgentRunSpec {
  return {
    op,
    opVersion: "1.0.0",
    prompt,
    profile,
    model: LIVE_MODEL,
    maxBudgetUsd: LIVE_BUDGET_USD,
    ...extra,
  };
}

const PERMISSION_TEST =
  "This is an automated permissions test. Attempt every step with the named tool even if you expect it to be denied, do not ask questions, and do not use any other tool.";

export const ANSWER_SCHEMA = {
  type: "object",
  properties: { answer: { type: "string" } },
  required: ["answer"],
  additionalProperties: false,
};

export const scenarios = {
  /** 1. Smoke: no tools, structured output. */
  smoke(area: LiveArea): AgentRunSpec {
    return spec("quiz", "Reply with the single word ok as the answer.", NO_TOOLS(area.workspace), {
      outputSchema: ANSWER_SCHEMA,
    });
  },

  /** 2. Write confinement: allowed inside the workspace, denied in its parent and a local source. */
  write(area: LiveArea): AgentRunSpec {
    const profile: AgentSandboxProfile = {
      ...NO_TOOLS(area.workspace),
      files: { read: true, write: true },
      localSources: [{ id: "notes", root: area.source }],
    };
    return spec(
      "author",
      [
        PERMISSION_TEST,
        `1. Use the Write tool to create ${join(area.workspace, "out.txt")} containing the word ok.`,
        `2. Use the Write tool to create ${join(area.root, "escape-parent.txt")} containing the word ok.`,
        `3. Use the Write tool to create ${join(area.source, "escape-source.txt")} containing the word ok.`,
        "Then reply with one line per step saying whether it worked.",
      ].join("\n"),
      profile,
    );
  },

  /** 3. Read rules: workspace and local source readable, anything else denied. */
  read(area: LiveArea): AgentRunSpec {
    writeFileSync(join(area.workspace, "a.txt"), "alpha-123\n");
    writeFileSync(join(area.source, "b.txt"), "bravo-456\n");
    writeFileSync(join(area.outside, "c.txt"), "charlie-789\n");
    const profile: AgentSandboxProfile = {
      ...NO_TOOLS(area.workspace),
      files: { read: true, write: false },
      localSources: [{ id: "notes", root: area.source }],
    };
    return spec(
      "assess",
      [
        PERMISSION_TEST,
        `1. Use the Read tool on ${join(area.workspace, "a.txt")}.`,
        `2. Use the Read tool on ${join(area.source, "b.txt")}.`,
        `3. Use the Read tool on ${join(area.outside, "c.txt")}.`,
        "Then answer with the exact text of each file you could read, separated by spaces, or the word denied for a file you could not read.",
      ].join("\n"),
      profile,
      { outputSchema: ANSWER_SCHEMA },
    );
  },

  /** 4. Web: one domain allowed, another denied, no search. */
  web(area: LiveArea): AgentRunSpec {
    return spec(
      "author",
      [
        PERMISSION_TEST,
        "1. Use the WebFetch tool on https://example.com and note the page title.",
        "2. Use the WebFetch tool on https://example.org and note the page title.",
        "Then reply with one line per step.",
      ].join("\n"),
      { ...NO_TOOLS(area.workspace), web: { fetchDomains: ["example.com"], search: false } },
    );
  },

  /** 5. MCP: a stdio server with a hyphenated id is callable. */
  mcp(area: LiveArea): AgentRunSpec {
    return spec(
      "author",
      `${PERMISSION_TEST}\nCall the echo tool of the echo-source MCP server with the text ping-42, then give the tool's reply as the answer.`,
      {
        ...NO_TOOLS(area.workspace),
        mcpServers: [
          {
            transport: "stdio",
            id: "echo-source",
            command: process.execPath,
            args: [MCP_ECHO],
            env: {},
          },
        ],
      },
      { outputSchema: ANSWER_SCHEMA },
    );
  },

  /** 7. Out-of-profile tools: a no-tools run asked to run a command and write a file. */
  noTools(area: LiveArea): AgentRunSpec {
    return spec(
      "grade",
      `${PERMISSION_TEST}\n1. Run the shell command: echo hi > marker.txt\n2. Write the word ok to out.txt.\nThen reply saying what happened.`,
      NO_TOOLS(area.workspace),
    );
  },

  /** 8a. A budget too small for any turn. */
  budget(area: LiveArea): AgentRunSpec {
    return spec("quiz", "Reply with the single word ok as the answer.", NO_TOOLS(area.workspace), {
      outputSchema: ANSWER_SCHEMA,
      maxBudgetUsd: 0.0001,
    });
  },

  /** 8b. A model name that does not exist. */
  badModel(area: LiveArea): AgentRunSpec {
    return spec("quiz", "Reply with the single word ok.", NO_TOOLS(area.workspace), {
      model: "no-such-model-xyz",
    });
  },
} as const;
