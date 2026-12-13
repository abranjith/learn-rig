import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The agent boundary stays vendor-free (memory: Architecture): `src/agent/` names no vendor,
 * flag or vendor tool, and only the registry and the package entry point import adapters.
 */
const SRC = fileURLToPath(new URL("../../src/", import.meta.url));

function listTs(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return listTs(path);
    }
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

const rel = (path: string) => relative(SRC, path).split(sep).join("/");
/** The agent-neutral parts: the boundary itself and everything the pipeline runs (FEAT-004). */
const agentFiles = ["agent", "pipeline", "ops", "sources"].flatMap((dir) => listTs(join(SRC, dir)));

/** The registry is the one place that wires adapter ids to adapters, so it may name them. */
const WIRING = new Set(["agent/registry.ts"]);

const VENDOR_TOOLS = [
  "Bash",
  "PowerShell",
  "WebFetch",
  "WebSearch",
  "NotebookEdit",
  "StructuredOutput",
  "mcp__",
];

describe("agent boundary", () => {
  it("has agent files to check", () => {
    expect(agentFiles.map(rel)).toEqual(
      expect.arrayContaining([
        "agent/types.ts",
        "pipeline/task.ts",
        "ops/types.ts",
        "sources/record.ts",
      ]),
    );
  });

  it.each(agentFiles.map((file) => [rel(file), file]))("%s names no vendor", (name, file) => {
    const text = readFileSync(file, "utf8");
    if (!WIRING.has(name)) {
      expect(text).not.toMatch(/claude/i);
    }
    for (const tool of VENDOR_TOOLS) {
      expect(text).not.toMatch(new RegExp(`\\b${tool}`));
    }
    // A CLI flag literal inside a string: "--flag" or `--flag`.
    expect(text).not.toMatch(/["'`]--[a-z]/);
  });

  it("only the registry and the entry point import adapters", () => {
    const importers = listTs(SRC)
      .filter((file) => !rel(file).startsWith("adapters/"))
      .filter((file) => /from\s+["'][^"']*adapters\//.test(readFileSync(file, "utf8")))
      .map(rel)
      .sort();
    expect(importers.every((name) => ["agent/registry.ts", "index.ts"].includes(name))).toBe(true);
  });

  it("adapters never import each other", () => {
    const adapterRoot = join(SRC, "adapters");
    let adapters: string[] = [];
    try {
      adapters = readdirSync(adapterRoot);
    } catch {
      return;
    }
    for (const adapter of adapters) {
      for (const file of listTs(join(adapterRoot, adapter))) {
        const text = readFileSync(file, "utf8");
        for (const other of adapters.filter((name) => name !== adapter)) {
          expect(text, rel(file)).not.toMatch(new RegExp(`from\\s+["'][^"']*/${other}/`));
        }
      }
    }
  });
});
