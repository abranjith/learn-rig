import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { summarizeEvents } from "../../../scripts/fixture-summary.js";
import { createClaudeStreamParser } from "../../../src/adapters/claude-code/stream.js";
import {
  CLAUDE_CODE_SUPPORTED_RANGE,
  isSupportedVersion,
} from "../../../src/adapters/claude-code/version.js";
import { collectEvents } from "../../../src/agent/run.js";
import type { AgentEvent } from "../../../src/agent/types.js";
import { FIXTURES } from "./fake.js";

/**
 * Contract tests: every recorded (and synthetic) Claude Code stream goes through the parser and
 * `collectRun`, and must match the summary kept next to it. Runs in CI with no agent.
 */
interface Expected {
  readonly scenario: string;
  readonly recordedWith: string;
  readonly expectation: {
    readonly version: string;
    readonly tools: string[];
    readonly mcpServerIds: string[];
    readonly folders: string[];
    readonly outputRequested: boolean;
  };
  readonly ok: boolean;
  readonly events: unknown[];
}

const cases = readdirSync(FIXTURES, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((dir) =>
    readdirSync(join(FIXTURES, dir.name))
      .filter((name) => name.endsWith(".jsonl"))
      .map((name) => ({
        version: dir.name,
        name: name.replace(/\.jsonl$/, ""),
        path: join(FIXTURES, dir.name, name),
      })),
  );

function replay(path: string, expected: Expected): AgentEvent[] {
  const parser = createClaudeStreamParser(
    {
      version: expected.expectation.version,
      tools: new Set(expected.expectation.tools),
      mcpServerIds: new Set(expected.expectation.mcpServerIds),
      pageTool: false,
      folders: expected.expectation.folders,
      outputRequested: expected.expectation.outputRequested,
      platform: "posix",
    },
    { now: () => 0 },
  );
  const events: AgentEvent[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    events.push(...parser.push(line));
  }
  events.push(...parser.end({ code: 0, signal: null, stderrTail: "" }));
  return events;
}

describe("recorded Claude Code fixtures", () => {
  it("covers every supported version that has fixtures, with the required scenarios", () => {
    const versions = [...new Set(cases.map((entry) => entry.version))];
    expect(versions.length).toBeGreaterThan(0);
    for (const version of versions) {
      expect(isSupportedVersion(version), `${version} vs ${CLAUDE_CODE_SUPPORTED_RANGE}`).toBe(
        true,
      );
      const names = cases.filter((entry) => entry.version === version).map((entry) => entry.name);
      expect(names).toEqual(
        expect.arrayContaining([
          "structured-output-success",
          "write-denied",
          "read-rules",
          "mcp-tool-call",
          "budget-exceeded",
          "synthetic-rate-limit-rejected",
          "synthetic-auth-401",
        ]),
      );
    }
  });

  it.each(cases.map((entry) => [`${entry.version}/${entry.name}`, entry] as const))(
    "%s replays to its expected events",
    async (_label, entry) => {
      const expected = JSON.parse(
        readFileSync(entry.path.replace(/\.jsonl$/, ".expected.json"), "utf8"),
      ) as Expected;
      const events = replay(entry.path, expected);
      expect(summarizeEvents(events)).toEqual(expected.events);
      const run = await collectEvents(events);
      expect(run.ok).toBe(expected.ok);
    },
  );

  it("a fixture checked against a different preflight version is refused", async () => {
    const entry = cases.find((item) => item.name === "structured-output-success");
    expect(entry).toBeDefined();
    const expected = JSON.parse(
      readFileSync((entry?.path ?? "").replace(/\.jsonl$/, ".expected.json"), "utf8"),
    ) as Expected;
    const events = replay(entry?.path ?? "", {
      ...expected,
      expectation: { ...expected.expectation, version: "2.1.999" },
    });
    const run = await collectEvents(events);
    expect(run.error?.code).toBe("agent_unsupported");
  });
});
