// @module-tag git
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseJobLog } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createLogger } from "../../src/job/logger.js";
import type { AgentOpDefinition } from "../../src/ops/types.js";
import type { RunnerEnv } from "../../src/pipeline/context.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { type PageToolHandle, startPageTool } from "../../src/sources/page-tool.js";
import { createFakeEnv, type FakeConfig } from "../adapters/claude-code/fake.js";
import { init, result } from "../adapters/claude-code/lines.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  followUp,
  type JobDirs,
  makeJobDirs,
  testEnv,
  testPoolOp,
  usageEvent,
  workspaceAgent,
} from "../helpers/test-ops.js";

/** A test-only open-web op named after the one FEAT-024 adds. It writes one file. */
const researchOp: AgentOpDefinition<Record<string, never>> = {
  name: "research",
  version: "1.0.0",
  mode: "agent",
  argsSchema: z.strictObject({}) as z.ZodType<Record<string, never>>,
  requiresApproved: false,
  capabilities: {
    files: { read: true, write: true },
    sources: false,
    webSearch: false,
    openWeb: true,
  },
  skill: "research",
  async planTasks() {
    return [{ id: "find-pages", scope: "rig", nodes: [] }];
  },
  async stage() {
    return { files: { "brief.md": "Find pages.\n" }, prompt: "Find pages." };
  },
  async collect(ctx) {
    const manifest = await ctx.readHead("rig.yaml");
    return { writes: { "rig.yaml": `${manifest}# researched\n` }, message: "propose pages" };
  },
};

const PROSE = "Exhale steadily under water, then turn your head to breathe. ".repeat(8);
const READ = [
  "https://docs.example.com/guide",
  "https://docs.example.com/to-router",
  "https://localhost/",
  "https://www.example.org/last",
];

const TOOL = "mcp__learn-rig-web__read_page";
const started = (overrides: Record<string, unknown> = {}) =>
  init({
    tools: ["Read", "Glob", "Grep", "Write", "Edit", "WebSearch", TOOL],
    mcp_servers: [{ name: "learn-rig-web", status: "connected" }],
    additional_directories: [],
    ...overrides,
  });
const WORKS = [started(), result({ structured_output: undefined })];
const NO_PAGE_TOOL = [started({ mcp_servers: [{ name: "learn-rig-web", status: "failed" }] })];

let temp: TempRig;
let dirs: JobDirs;
let fake: ReturnType<typeof createFakeEnv>;
let handles: PageToolHandle[];
/** Every host the fake web received a request for. */
let requested: string[];
let logged: string;

beforeEach(async () => {
  temp = await makeTempRig("swimming-mini");
  dirs = await makeJobDirs();
  fake = createFakeEnv();
  handles = [];
  requested = [];
  logged = "";
});
afterEach(async () => {
  fake.cleanup();
  await temp.cleanup();
  await dirs.cleanup();
});

const web: typeof fetch = async (input) => {
  const url = new URL(String(input));
  requested.push(url.hostname);
  return url.pathname === "/to-router"
    ? new Response(null, { status: 302, headers: { location: "https://192.168.0.1/admin" } })
    : new Response(PROSE, { headers: { "content-type": "text/plain" } });
};

function env(config: FakeConfig, overrides: Partial<RunnerEnv> = {}): RunnerEnv {
  fake.setConfig(config);
  return testEnv(temp, dirs, {
    adapter: fake.adapter(),
    logger: createLogger({
      level: "debug",
      destination: {
        write: (line: string) => {
          logged += line;
        },
      },
    }),
    pageTool: async (setup) => {
      const handle = await startPageTool({ ...setup, userAgent: "learn-rig/test", fetch: web });
      handles.push(handle);
      return handle;
    },
    ...overrides,
  });
}

const logText = (jobId: string) => readFileSync(join(dirs.jobsDir, `${jobId}.jsonl`), "utf8");
function pagesIn(jobId: string) {
  const parsed = parseJobLog(logText(jobId));
  expect(parsed.invalidLines).toEqual([]);
  return parsed.events.flatMap((event) => (event.type === "web_page" ? [event] : []));
}

async function expectAllClosed(count: number) {
  expect(handles).toHaveLength(count);
  for (const { endpoint } of handles) {
    await expect(fetch(endpoint.url)).rejects.toThrow();
  }
}

describe("an open-web task", { timeout: 60_000 }, () => {
  it("runs from start to commit, and its log names every host", async () => {
    const job = await runJob(
      researchOp,
      temp.rigDir,
      {},
      {},
      env({ readPages: READ, lines: WORKS }),
    );
    expect(job.tasks[0]?.error).toBeUndefined();
    expect(job).toMatchObject({ status: "succeeded", commits: 1 });

    const report = fake.reports().find(({ pages }) => pages !== undefined);
    expect(report?.pages?.map(({ isError }) => isError)).toEqual([false, true, true, false]);

    const pages = pagesIn(job.jobId);
    expect(pages.map(({ url, ok, hops }) => [url, ok, hops])).toEqual([
      [READ[0], true, [{ host: "docs.example.com", contacted: true }]],
      [
        READ[1],
        false,
        [
          { host: "docs.example.com", contacted: true },
          { host: "192.168.0.1", contacted: false },
        ],
      ],
      [READ[2], false, [{ host: "localhost", contacted: false }]],
      [READ[3], true, [{ host: "www.example.org", contacted: true }]],
    ]);
    expect(pages[0]).toMatchObject({
      taskId: "find-pages",
      attempt: 1,
      finalUrl: READ[0],
      mediaType: "text/plain",
      chars: PROSE.trim().length,
    });
    expect(pages[1]).toMatchObject({ problem: { code: "private_address" } });

    // The audit rule: what the web saw is exactly what the log says was contacted.
    const contacted = pages.flatMap(({ hops }) => hops.filter((hop) => hop.contacted));
    expect(contacted.map(({ host }) => host)).toEqual(requested);

    const token = handles[0]?.endpoint.token ?? "";
    expect(report?.mcpConfig).toContain(token);
    expect(report?.argv.join(" ")).not.toContain(token);
    expect(logText(job.jobId)).not.toContain(token);
    expect(logged).not.toContain(token);
    expect(JSON.stringify(job)).not.toContain(token);
    await expectAllClosed(1);
  });

  it("logs a page whose address became too long, cut to the event's limits", async () => {
    const long = `https://www.example.org/${"x".repeat(3000)}`;
    const environment = env(
      { readPages: [READ[0] as string], lines: WORKS },
      {
        pageTool: (setup) =>
          startPageTool({
            ...setup,
            userAgent: "learn-rig/test",
            fetch: async (input) =>
              String(input) === READ[0]
                ? new Response(null, { status: 302, headers: { location: long } })
                : new Response(PROSE, { headers: { "content-type": "text/plain" } }),
          }),
      },
    );
    const job = await runJob(researchOp, temp.rigDir, {}, {}, environment);
    expect(pagesIn(job.jobId)[0]?.finalUrl).toBe(long.slice(0, 2048));
  });

  it("a retry gets a new page tool and a new token", async () => {
    const first = join(fake.root, "first.jsonl");
    const second = join(fake.root, "second.jsonl");
    writeFileSync(first, NO_PAGE_TOOL.join("\n"));
    writeFileSync(second, WORKS.join("\n"));
    const job = await runJob(researchOp, temp.rigDir, {}, {}, env({ sequence: [first, second] }));
    expect(job.tasks[0]).toMatchObject({ status: "succeeded", attempts: 2 });
    expect(handles[0]?.endpoint.token).not.toBe(handles[1]?.endpoint.token);
    await expectAllClosed(2);
  });

  it("closes the page tool after every failed attempt", async () => {
    const job = await runJob(researchOp, temp.rigDir, {}, {}, env({ lines: NO_PAGE_TOOL }));
    expect(job.tasks[0]).toMatchObject({
      status: "failed",
      attempts: 3,
      error: { code: "agent_failed" },
    });
    expect(job.tasks[0]?.error?.message).not.toContain(handles[0]?.endpoint.token);
    await expectAllClosed(3);
  });

  it("closes the page tool when the job is stopped", async () => {
    const controller = new AbortController();
    const job = runJob(
      researchOp,
      temp.rigDir,
      {},
      {},
      env({ readPages: [READ[0] as string], hang: true }, { signal: controller.signal }),
    );
    await vi.waitFor(() => expect(requested).toHaveLength(1), { timeout: 20_000 });
    controller.abort();
    expect((await job).tasks[0]?.status).toBe("cancelled");
    await expectAllClosed(1);
  });

  it("a page tool that can't start fails the attempt, which is retried", async () => {
    const pageTool = vi.fn(() => Promise.reject(new Error("no free port")));
    const job = await runJob(researchOp, temp.rigDir, {}, {}, env({ lines: WORKS }, { pageTool }));
    expect(job.tasks[0]).toMatchObject({ status: "failed", error: { code: "agent_failed" } });
    expect(job.tasks[0]?.error?.message).toContain("no free port");
    expect(pageTool).toHaveBeenCalledTimes(3);
  });

  it("a dry run starts no server and shows a placeholder", async () => {
    const dry = await dryRunJob(researchOp, temp.rigDir, {}, {}, env({}));
    expect(dry.problems).toEqual([]);
    expect(handles).toEqual([]);
    const files = dry.tasks[0]?.invocation?.files["mcp.json"];
    expect(files).toContain("http://127.0.0.1:<port>/mcp");
    expect(files).toContain("<redacted>");
  });

  it("an op without the open web never starts one", async () => {
    const pageTool = vi.fn(() => Promise.reject(new Error("must not start")));
    const adapter = workspaceAgent((ws) => {
      ws.write("practice.yaml", `${ws.read("practice.yaml")}${followUp("q-x", "Is it so?")}`);
      return [usageEvent(0.1)];
    });
    const node = "side-breathing";
    await runJob(
      testPoolOp,
      temp.rigDir,
      { nodes: [node] },
      {},
      testEnv(temp, dirs, { adapter, pageTool }),
    );
    expect(adapter.calls.length).toBeGreaterThan(0);
    expect(adapter.calls[0]?.pageTool).toBeUndefined();
    expect(pageTool).not.toHaveBeenCalled();
  });
});
