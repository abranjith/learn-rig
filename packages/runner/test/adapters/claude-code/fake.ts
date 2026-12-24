import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type ClaudeCodeAdapterOptions,
  createClaudeCodeAdapter,
} from "../../../src/adapters/claude-code/adapter.js";

export const FAKE_CLAUDE = fileURLToPath(
  new URL("../../fixtures/fake-claude.mjs", import.meta.url),
);
export const FIXTURES = fileURLToPath(new URL("../../fixtures/claude-code/", import.meta.url));

export interface FakeConfig {
  version?: string;
  versionOutput?: string;
  fixture?: string;
  sequence?: string[];
  outputs?: Record<string, string>[];
  lines?: string[];
  readPages?: string[];
  delayMs?: number;
  hang?: boolean;
  childPidFile?: string;
  pidFile?: string;
  stderr?: string;
  exitCode?: number;
  versionExitCode?: number;
}

export interface FakeReport {
  argv: string[];
  stdin: string;
  envKeys: string[];
  cwd: string;
  pid: number;
  mcpConfig: string | null | undefined;
  instructions: string | null | undefined;
  pages?: { url: string; isError: boolean; text: string }[];
}

/** A temp folder with a fake-claude config, report file and workspace. */
export function createFakeEnv(config: FakeConfig = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "lr-fake-")));
  const workspace = join(root, "ws");
  const reportPath = join(root, "report.jsonl");
  const configPath = join(root, "config.json");
  const setConfig = (next: FakeConfig) =>
    writeFileSync(configPath, JSON.stringify({ ...next, report: reportPath }));
  setConfig(config);
  return {
    root,
    workspace,
    configPath,
    setConfig,
    adapter(options: Omit<ClaudeCodeAdapterOptions, "executable" | "executablePrefixArgs"> = {}) {
      return createClaudeCodeAdapter({
        executable: process.execPath,
        executablePrefixArgs: [FAKE_CLAUDE, configPath],
        ...options,
      });
    },
    reports(): FakeReport[] {
      try {
        return readFileSync(reportPath, "utf8")
          .split("\n")
          .filter((line) => line !== "")
          .map((line) => JSON.parse(line) as FakeReport);
      } catch {
        return [];
      }
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
