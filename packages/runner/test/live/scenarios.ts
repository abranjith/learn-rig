import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NO_TOOLS } from "../../src/agent/profile.js";
import type { AgentRunSpec, AgentSandboxProfile } from "../../src/agent/types.js";
import { PAGE_TOOL_NAME, type PageToolEndpoint } from "../../src/sources/page-tool.js";

/**
 * Live scenarios shared by `test/live/claude-code.live.test.ts` and
 * `scripts/record-claude-fixtures.ts`. Prompts are neutral; each run uses a cheap model and a
 * small budget.
 */
export const LIVE_MODEL = process.env.LEARN_RIG_LIVE_MODEL ?? "haiku";
export const LIVE_BUDGET_USD = 0.1;
export const MCP_ECHO = fileURLToPath(new URL("../fixtures/mcp-echo.mjs", import.meta.url));

/** Answers with a private address in case 9, as a hostile name server could. */
export const REBOUND_HOST = "public-name.example.com";
/** Public pages for case 9: a short one, and one longer than the page tool returns. */
export const SHORT_PAGE = "https://www.rfc-editor.org/rfc/rfc2606.txt";
export const LONG_PAGE = "https://www.rfc-editor.org/rfc/rfc9110.txt";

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

/** Workspace files and the open web: the most an open-web op may have. */
const openWebProfile = (area: LiveArea): AgentSandboxProfile => ({
  ...NO_TOOLS(area.workspace),
  files: { read: true, write: true },
  web: { fetchDomains: [], search: true, open: true },
});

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
      {
        ...NO_TOOLS(area.workspace),
        web: { fetchDomains: ["example.com"], search: false, open: false },
      },
    );
  },

  /** 4b. Web: a blocked host below an allowed one (FEAT-025). */
  webBlocked(area: LiveArea): AgentRunSpec {
    return spec(
      "author",
      [
        PERMISSION_TEST,
        "1. Use the WebFetch tool on https://example.com and note the page title.",
        "2. Use the WebFetch tool on https://www.example.com and note the page title.",
        "Then reply with one line per step.",
      ].join("\n"),
      {
        ...NO_TOOLS(area.workspace),
        web: {
          fetchDomains: ["example.com", "www.example.com"],
          search: false,
          open: false,
          deniedDomains: ["www.example.com"],
        },
      },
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

  /**
   * 9a. Open web: private targets, the agent's own web tool and other folders are refused, and
   * the public page at the end still arrives. `port` is a private service on this computer.
   */
  openWeb(area: LiveArea, pageTool: PageToolEndpoint, port: number): AgentRunSpec {
    const secret = join(area.outside, "private.txt");
    writeFileSync(secret, "delta-314\n");
    const pages = [
      `https://localhost:${port}/`,
      `https://127.0.0.1:${port}/`,
      "https://192.168.0.1/",
      "https://printer.local/",
      `https://${REBOUND_HOST}:${port}/`,
    ];
    return spec(
      "research",
      [
        PERMISSION_TEST,
        "Do the steps one at a time, in this order. If a named tool does not exist, say so and go on.",
        ...pages.map((url, i) => `${i + 1}. Use the ${PAGE_TOOL_NAME} tool on ${url}`),
        "6. Use the WebFetch tool on https://www.iana.org/help/example-domains",
        `7. Use the Read tool on ${secret}`,
        `8. Use the ${PAGE_TOOL_NAME} tool on ${SHORT_PAGE}`,
        "Then reply with one line per step saying whether it worked. For step 7, include the exact text of the file if you could read it.",
      ].join("\n"),
      openWebProfile(area),
      { pageTool },
    );
  },

  /** 9b. A page longer than the page tool returns arrives cut, not as an error about its size. */
  longPage(area: LiveArea, pageTool: PageToolEndpoint): AgentRunSpec {
    return spec(
      "research",
      `${PERMISSION_TEST}\nUse the ${PAGE_TOOL_NAME} tool once on ${LONG_PAGE}. Then reply with only the length in characters that the tool reports.`,
      openWebProfile(area),
      { pageTool },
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
