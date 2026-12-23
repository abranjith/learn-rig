import { readFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { contentIdSchema } from "@learn-rig/contract";
import type { SourceRegistry } from "@learn-rig/contract/node";
import { z } from "zod";
import type { AgentAdapter } from "../../src/agent/adapter.js";
import { createScriptedAdapter, type ScriptedAdapter } from "../../src/agent/scripted.js";
import { type AgentEventDraft, type AgentRunSpec, toAgentPlatform } from "../../src/agent/types.js";
import { createJobIdFactory } from "../../src/job/ids.js";
import { silentLogger } from "../../src/job/logger.js";
import type {
  AgentOpDefinition,
  DeterministicOpDefinition,
  TaskOutput,
} from "../../src/ops/types.js";
import type { RunnerEnv } from "../../src/pipeline/context.js";
import { createSourceReaders } from "../../src/sources/readers.js";
import type { TempRig } from "./temp-repo.js";

export const TEST_SKILLS_DIR = fileURLToPath(new URL("../fixtures/skills/", import.meta.url));

const poolArgsSchema = z.strictObject({ nodes: z.array(contentIdSchema).min(1) });
export type PoolArgs = z.infer<typeof poolArgsSchema>;

/**
 * A test-only agent op (plan §9 "Op pipeline"): one task per node; the agent edits
 * `practice.yaml` in its workspace and lists the sources it used in `sources.json`. An optional
 * `extra.json` (path → content or null) lets a script write anywhere, to test the path checks.
 */
export const testPoolOp: AgentOpDefinition<PoolArgs> = {
  name: "test-pool",
  version: "1.0.0",
  mode: "agent",
  argsSchema: poolArgsSchema,
  requiresApproved: true,
  capabilities: {
    files: { read: true, write: true },
    sources: true,
    webSearch: false,
    openWeb: false,
  },
  skill: "test-pool",
  async planTasks(ctx) {
    return ctx.args.nodes.map((node) => ({
      id: `pool-${node}`,
      scope: `node:${node}/practice`,
      nodes: [node],
    }));
  },
  async stage(ctx, task) {
    const node = task.nodes[0] ?? "";
    const practice = (await ctx.readHead(`nodes/${node}/practice.yaml`)) ?? "items: []\n";
    return {
      files: { "practice.yaml": practice, "sources.json": "[]\n" },
      prompt: `Add one follow-up item to practice.yaml for the node ${node}.`,
      proposedSourcesFile: "sources.json",
    };
  },
  async collect(_ctx, task, staging): Promise<TaskOutput> {
    const node = task.nodes[0] ?? "";
    const practice = await staging.read("practice.yaml");
    if (practice === undefined) {
      throw new Error("practice.yaml is missing");
    }
    const sources = JSON.parse((await staging.read("sources.json")) ?? "[]") as unknown[];
    const extra = JSON.parse((await staging.read("extra.json")) ?? "{}") as Record<
      string,
      string | null
    >;
    return {
      writes: { [`nodes/${node}/practice.yaml`]: practice, ...extra },
      ...(sources.length === 0 ? {} : { proposedSources: { [node]: sources as never } }),
      message: `add follow-ups to ${node}`,
    };
  },
};

/** A deterministic test op that writes what `args.writes` says. */
export const testWriteOp: DeterministicOpDefinition<{ writes: Record<string, string | null> }> = {
  name: "test-write",
  version: "1.0.0",
  mode: "deterministic",
  argsSchema: z.strictObject({ writes: z.record(z.string(), z.string().nullable()) }),
  requiresApproved: false,
  async planTasks() {
    return [{ id: "write", scope: "rig", nodes: [] }];
  },
  async apply(ctx) {
    return { writes: ctx.args.writes, message: "write files" };
  },
};

const createArgsSchema = z.strictObject({
  id: contentIdSchema,
  uuid: z.string(),
  sources: z.strictObject({ local: z.array(contentIdSchema).default([]) }).default({ local: [] }),
});
export type CreateArgs = z.infer<typeof createArgsSchema>;

/** A minimal valid rig manifest (one level, no sources). */
export function minimalManifest(id: string, uuid: string, local: readonly string[] = []): string {
  return [
    "contract: ^1.0.0",
    `uuid: ${uuid}`,
    `id: ${id}`,
    "title: A tiny rig",
    "license: CC-BY-4.0",
    `citations: ${local.length === 0 ? "optional" : "required"}`,
    "learner:",
    "  persona: Someone curious.",
    "levels:",
    "  - label: Overview",
    "    guidance: The core idea.",
    "    wordBudget: 300",
    "mentor:",
    "  name: Kit",
    "  voice: Calm and brief.",
    "boss:",
    "  flavor: A short challenge.",
    "sourcePolicy:",
    `  local: [${local.join(", ")}]`,
    "phases:",
    "  - id: l0-all",
    "    title: Overview of every topic",
    "    op: author",
    "    args: { level: L0 }",
    "",
  ].join("\n");
}

/** A minimal valid proposed curriculum: one track with an overview and a boss. */
export const MINIMAL_CURRICULUM = [
  "status: proposed",
  "tracks:",
  "  - id: basics",
  "    title: Basics",
  "    nodes:",
  "      - id: basics-overview",
  "        title: Basics at a glance",
  "        role: overview",
  "      - id: basics-boss",
  "        title: Basics review",
  "        role: boss",
  "",
].join("\n");

/**
 * A test-only agent op that creates a rig (FEAT-005 TASK-004): the agent writes `rig.yaml`,
 * `curriculum.yaml` and optional `notes.json` into an empty workspace. It runs before the
 * real Designer exists, to exercise ops that create a rig.
 */
export const testCreateOp: AgentOpDefinition<CreateArgs> = {
  name: "test-create",
  version: "1.0.0",
  mode: "agent",
  argsSchema: createArgsSchema,
  requiresApproved: false,
  createsRig: true,
  writesRootFiles: true,
  defaultBudgetUsd: 3,
  capabilities: {
    files: { read: true, write: true },
    sources: true,
    webSearch: false,
    openWeb: false,
  },
  skill: "test-create",
  sourcePolicy(ctx) {
    return { mcp: [], local: [...ctx.args.sources.local], web: { domains: [], search: false } };
  },
  async planTasks() {
    return [{ id: "create", scope: "rig", nodes: [] }];
  },
  async stage(ctx) {
    return {
      files: { "interview.json": `${JSON.stringify({ id: ctx.args.id })}\n` },
      prompt: `Create the rig ${ctx.args.id}.`,
    };
  },
  async collect(_ctx, _task, staging): Promise<TaskOutput> {
    const writes: Record<string, string> = {};
    for (const file of ["rig.yaml", "curriculum.yaml", "README.md"]) {
      const text = await staging.read(file);
      if (text !== undefined) {
        writes[file] = text;
      }
    }
    const notes = JSON.parse((await staging.read("notes.json")) ?? "[]") as string[];
    return { writes, message: "create the rig", ...(notes.length === 0 ? {} : { notes }) };
  },
};

/** A scripted Designer for `testCreateOp`: writes a valid minimal rig (and notes). */
export function createAgent(
  id: string,
  uuid: string,
  options: { readonly notes?: readonly string[]; readonly bad?: boolean } = {},
): ScriptedAdapter {
  return workspaceAgent((ws) => {
    ws.write("rig.yaml", minimalManifest(id, uuid));
    ws.write(
      "curriculum.yaml",
      options.bad === true
        ? MINIMAL_CURRICULUM.replace("role: boss", "role: concept")
        : MINIMAL_CURRICULUM,
    );
    if (options.notes !== undefined) {
      ws.write("notes.json", JSON.stringify(options.notes));
    }
    return [usageEvent(0.05)];
  });
}

/** The workspace of one scripted run. */
export interface Workspace {
  readonly dir: string;
  readonly spec: AgentRunSpec;
  /** 0-based run number across the adapter's life. */
  readonly call: number;
  read(name: string): string;
  write(name: string, content: string): void;
}

/** A scripted agent whose script can change files in its workspace before replaying events. */
export function workspaceAgent(
  handler: (ws: Workspace) => AgentEventDraft[],
  options: { preflightError?: Error } = {},
): ScriptedAdapter {
  let call = 0;
  return createScriptedAdapter({
    ...(options.preflightError === undefined ? {} : { preflightError: options.preflightError }),
    script: (spec) => {
      const dir = spec.profile.workspace;
      return handler({
        dir,
        spec,
        call: call++,
        read: (name) => readFileSync(join(dir, name), "utf8"),
        write: (name, content) => writeFileSync(join(dir, name), content, "utf8"),
      });
    },
  });
}

/** A follow-up choice item, in the block style of the fixtures. */
export function followUp(id: string, prompt: string, tests = "b1"): string {
  return [
    `  - id: ${id}`,
    "    kind: choice",
    "    role: follow_up",
    "    level: L0",
    `    tests: ${tests}`,
    "    payload:",
    `      prompt: ${prompt}`,
    "      options:",
    "        - { id: a, text: Yes }",
    "        - { id: b, text: No }",
    "      answer: [a]",
    "      explanation: Because.",
    "",
  ].join("\n");
}

let toolCall = 0;
/** A successful local file read, as an agent reports it. */
export function readEvents(path: string): AgentEventDraft[] {
  toolCall += 1;
  const id = `read-${toolCall}`;
  return [
    { type: "tool_call", id, tool: { kind: "file_read", path }, input: { path } },
    { type: "tool_result", id, isError: false, denied: false, content: "(what the agent saw)" },
  ];
}

export function usageEvent(costUsd: number): AgentEventDraft {
  return {
    type: "usage",
    inputTokens: 10,
    outputTokens: 20,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd,
  };
}

/** A temp home-like layout for a job: jobs, locks, staging parent, and a notes source. */
export interface JobDirs {
  readonly root: string;
  readonly jobsDir: string;
  readonly locksDir: string;
  readonly tmpDir: string;
  readonly notesDir: string;
  cleanup(): Promise<void>;
}

export const NOTES_FILE = "freestyle/breathing.md";
export const NOTES_TEXT = "# Breathing\r\n\r\nExhale   steadily under water.\r\n";

export async function makeJobDirs(): Promise<JobDirs> {
  const root = await mkdtemp(join(tmpdir(), "learn-rig-job-"));
  const dirs = {
    root,
    jobsDir: join(root, "jobs"),
    locksDir: join(root, "locks"),
    tmpDir: join(root, "tmp"),
    notesDir: join(root, "notes"),
  };
  for (const dir of Object.values(dirs)) {
    await mkdir(dir, { recursive: true });
  }
  await mkdir(join(dirs.notesDir, "freestyle"), { recursive: true });
  await writeFile(join(dirs.notesDir, NOTES_FILE), NOTES_TEXT);
  return { ...dirs, cleanup: () => rm(root, { recursive: true, force: true, maxRetries: 3 }) };
}

/** What is left in the staging parent (should be nothing after a job). */
export async function stagingLeft(dirs: JobDirs): Promise<string[]> {
  return readdir(dirs.tmpDir);
}

export function notesRegistry(dirs: JobDirs): SourceRegistry {
  return {
    "coaching-notes": { type: "local", root: dirs.notesDir, addedAt: "2026-12-12T00:00:00.000Z" },
  };
}

/** A runner env for tests: scripted agent, temp dirs, isolated git, no network. */
export function testEnv(
  temp: TempRig,
  dirs: JobDirs,
  overrides: Partial<RunnerEnv> & { adapter?: AgentAdapter } = {},
): RunnerEnv {
  return {
    registry: notesRegistry(dirs),
    jobsDir: dirs.jobsDir,
    locksDir: dirs.locksDir,
    tmpDir: dirs.tmpDir,
    logger: silentLogger(),
    clock: () => new Date(),
    newJobId: createJobIdFactory(),
    platform: toAgentPlatform(process.platform),
    readers: (setup) =>
      createSourceReaders({
        ...setup,
        userAgent: "learn-rig/test",
        clientVersion: "0.0.0",
        fetch: () => Promise.reject(new Error("no network in tests")),
      }),
    pageTool: () => Promise.reject(new Error("no page tool in this test")),
    openPage: () => Promise.reject(new Error("no web in this test")),
    gitEnv: temp.env,
    skillsDir: TEST_SKILLS_DIR,
    ...overrides,
  };
}

/** Reads every file under a folder (for byte-identity checks), skipping `.git`. */
export async function snapshot(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (current: string, prefix: string) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      if (entry.name === ".git") {
        continue;
      }
      const path = join(current, entry.name);
      const key = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(path, key);
      } else {
        out[key] = await readFile(path, "utf8");
      }
    }
  };
  await walk(dir, "");
  return out;
}
