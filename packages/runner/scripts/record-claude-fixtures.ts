import { mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { createClaudeCodeAdapter } from "../src/adapters/claude-code/adapter.js";
import { buildClaudeInvocation } from "../src/adapters/claude-code/invocation.js";
import { collectRun } from "../src/agent/run.js";
import { toAgentPlatform } from "../src/agent/types.js";
import { createArea, scenarios } from "../test/live/scenarios.js";
import { summarizeEvents } from "./fixture-summary.js";
import { createSanitizer } from "./sanitize-fixture.js";

/*
 * Records live Claude Code streams into sanitized fixtures (FEAT-003 TASK-006). Run by hand
 * with a logged-in Claude Code: `pnpm --filter @learn-rig/runner record:fixtures`.
 * Writes test/fixtures/claude-code/<version>/<fixture>.jsonl and <fixture>.expected.json;
 * check the result with `pnpm check` before committing.
 */

const RECORDED = {
  smoke: "structured-output-success",
  write: "write-denied",
  read: "read-rules",
  mcp: "mcp-tool-call",
  budget: "budget-exceeded",
  badModel: "unknown-model",
} as const;

const FIXTURES = fileURLToPath(new URL("../test/fixtures/claude-code/", import.meta.url));

test("record Claude Code fixtures", async () => {
  const platform = toAgentPlatform(process.platform);
  const info = await createClaudeCodeAdapter().preflight();
  const outDir = join(FIXTURES, info.version);
  mkdirSync(outDir, { recursive: true });

  for (const [scenario, fixture] of Object.entries(RECORDED)) {
    const area = createArea("lr-rec-");
    try {
      const spec = scenarios[scenario as keyof typeof RECORDED](area);
      const lines: string[] = [];
      const adapter = createClaudeCodeAdapter({ onStdoutLine: (line) => lines.push(line) });
      const run = await collectRun(adapter.run(spec));
      const built = buildClaudeInvocation(spec, info, "<RUNDIR>", platform);
      if (!built.ok) {
        throw new Error(built.error.message);
      }
      const sanitizer = createSanitizer({
        paths: [
          { path: area.workspace, placeholder: "<WORKSPACE>" },
          { path: area.source, placeholder: "<SOURCE>" },
          { path: area.outside, placeholder: "<OUTSIDE>" },
          { path: area.root, placeholder: "<AREA>" },
          { path: tmpdir(), placeholder: "<TMP>" },
        ],
        home: homedir(),
      });
      const expectation = built.invocation.expectation;
      const expected = {
        scenario,
        recordedWith: info.version,
        expectation: {
          version: expectation.version,
          tools: [...expectation.tools],
          mcpServerIds: [...expectation.mcpServerIds],
          folders: expectation.folders.map((folder) => sanitizer.text(folder)),
          outputRequested: expectation.outputRequested,
        },
        ok: run.ok,
        events: summarizeEvents(run.events),
      };
      writeFileSync(
        join(outDir, `${fixture}.jsonl`),
        `${lines.map((line) => sanitizer.line(line)).join("\n")}\n`,
      );
      writeFileSync(
        join(outDir, `${fixture}.expected.json`),
        `${JSON.stringify(expected, null, 2)}\n`,
      );
      process.stdout.write(`recorded ${fixture}: ok=${run.ok} error=${run.error?.code ?? "-"}\n`);
    } finally {
      area.cleanup();
    }
  }
});
