// @module-tag git
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { error, parseJobLog, type SourcePolicy } from "@learn-rig/contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { AgentAdapter } from "../../src/agent/adapter.js";
import type { AgentErrorCode, AgentEventDraft } from "../../src/agent/types.js";
import type { AgentOpDefinition, VerifyInput } from "../../src/ops/types.js";
import type { JobOptions, RunnerEnv } from "../../src/pipeline/context.js";
import { dryRunJob } from "../../src/pipeline/dry-run.js";
import { runJob } from "../../src/pipeline/job.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import {
  type JobDirs,
  makeJobDirs,
  snapshot,
  stagingLeft,
  testEnv,
  usageEvent,
  type Workspace,
  workspaceAgent,
} from "../helpers/test-ops.js";

const NODE = "exhale-underwater";
const OTHER = "side-breathing";
const WANT = ["a", "b"];
const argsSchema = z.strictObject({
  nodes: z.array(z.string()).default([NODE]),
  open: z.boolean().default(true),
});
type Args = z.infer<typeof argsSchema>;

/** Every input `verify` got, in order. */
let verified: VerifyInput[];
let staged: unknown[];

/**
 * A test op whose agent lists what it finished in `done.json`. What passed is kept as progress;
 * a missing letter is a soft problem, and `broken` a hard one.
 */
const op: AgentOpDefinition<Args> = {
  name: "research",
  version: "1.0.0",
  mode: "agent",
  argsSchema: argsSchema as z.ZodType<Args>,
  requiresApproved: false,
  savesPartialWork: true,
  capabilities: {
    files: { read: true, write: true },
    sources: true,
    webSearch: false,
    openWeb: false,
  },
  capabilitiesFor: ({ args: { open } }) => ({ ...op.capabilities, sources: !open, openWeb: open }),
  policyFor: ({ args }, policy) =>
    args.open ? policy : { ...policy, web: { domains: [], search: false } },
  avoidedSites: () => ["example.net"],
  skill: "research",
  async planTasks({ args }) {
    return args.nodes.map((node) => ({ id: node, scope: `node:${node}`, nodes: [node] }));
  },
  async stage(_ctx, task, progress) {
    staged.push(progress);
    return { files: { "todo.json": "[]" }, prompt: `Work on ${task.id}.` };
  },
  async collect(_ctx, _task, staging) {
    const done = await staging.read("done.json");
    if (done === undefined) throw new Error("done.json is missing");
    return { writes: JSON.parse(done), message: "work" };
  },
  async verify(ctx, task, input) {
    verified.push(input);
    const done = Object.keys(input.output.writes).map((path) => path.split("/").at(-1) ?? "");
    if (done.includes("crash")) throw new Error("the check broke");
    const passed = [...new Set([...((input.progress as string[]) ?? []), ...done])].filter((x) =>
      WANT.includes(x),
    );
    const path = `nodes/${task.id}/practice.yaml`;
    const before = await ctx.readHead(path);
    return {
      output: {
        writes: passed.length === 0 ? {} : { [path]: `${before}# done: ${passed.join(" ")}\n` },
        message: "work",
      },
      diagnostics: done.includes("broken") ? [error("test.broken", path, "", "broken")] : [],
      soft: WANT.filter((x) => !passed.includes(x)).map((x) =>
        error("test.short", path, "", `${x} is missing`),
      ),
      progress: passed,
      empty: { code: "no_sources", message: "nothing was found" },
    };
  },
};

let temp: TempRig;
let dirs: JobDirs;
beforeEach(async () => {
  verified = [];
  staged = [];
  temp = await makeTempRig("swimming-mini");
  dirs = await makeJobDirs();
});
afterEach(async () => {
  await temp.cleanup();
  await dirs.cleanup();
});

const did = (ws: Workspace, ...names: string[]) =>
  ws.write(
    "done.json",
    JSON.stringify(Object.fromEntries(names.map((n) => [`${nodeDir(ws)}/${n}`, ""]))),
  );
const nodeDir = (ws: Workspace) => `nodes/${ws.spec.prompt.includes(OTHER) ? OTHER : NODE}`;
const failing = (code: AgentErrorCode, costUsd = 0.1): AgentEventDraft[] => [
  usageEvent(costUsd),
  { type: "error", code, message: `it ended: ${code}`, retryable: false },
];

/** An agent that does one listed thing per run. */
const steps = (...list: ((ws: Workspace) => unknown)[]) =>
  workspaceAgent((ws) => {
    const events = list[ws.call]?.(ws);
    return Array.isArray(events) ? events : [usageEvent(0.1)];
  });

function run(
  adapter: AgentAdapter,
  args: Partial<Args> = {},
  more: Partial<RunnerEnv> = {},
  options: JobOptions = {},
) {
  const env = testEnv(temp, dirs, {
    adapter,
    pageTool: async () => ({
      endpoint: { url: "http://127.0.0.1:9/mcp", token: "t".repeat(43) },
      close: async () => {},
    }),
    ...more,
  });
  return runJob(op, temp.rigDir, args, options, env);
}
const eventsOf = (jobId: string) =>
  parseJobLog(readFileSync(join(dirs.jobsDir, `${jobId}.jsonl`), "utf8")).events;
const gatesOf = (jobId: string) =>
  eventsOf(jobId).flatMap((event) => (event.type === "gate_result" ? [event] : []));
const practice = (node = NODE) =>
  readFileSync(join(temp.rigDir, "nodes", node, "practice.yaml"), "utf8");

describe("soft problems", { timeout: 60_000 }, () => {
  it("start another attempt that gets the progress and only what is left", async () => {
    const adapter = steps(
      (ws) => did(ws, "a"),
      (ws) => did(ws, "b"),
    );
    const result = await run(adapter);
    expect(result).toMatchObject({ status: "succeeded", commits: 1, tasks: [{ attempts: 2 }] });
    expect(practice()).toContain("# done: a b");
    expect(staged).toEqual([undefined, ["a"]]);
    expect(adapter.calls[1]?.prompt).toContain("only the topics listed here are left");
    expect(adapter.calls[1]?.prompt).toContain("b is missing");
    expect(adapter.calls[1]?.prompt).not.toContain("do the task again");
    expect(gatesOf(result.jobId).map(({ ok }) => ok)).toEqual([false, true]);
  });

  it("become warnings on the last attempt, and the output is saved", async () => {
    const result = await run(
      steps(
        (ws) => did(ws, "a"),
        (ws) => did(ws),
        (ws) => did(ws),
      ),
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1, tasks: [{ attempts: 3 }] });
    const last = gatesOf(result.jobId).at(-1);
    expect(last).toMatchObject({ ok: true, errors: 0, warnings: 1 });
    expect(last?.diagnostics).toMatchObject([{ code: "test.short", severity: "warning" }]);
  });

  it("the output of attempt 1 is saved when the budget is used up", async () => {
    const adapter = steps((ws) => {
      did(ws, "a");
      return [usageEvent(1)];
    });
    const result = await run(adapter);
    expect(result).toMatchObject({ status: "succeeded", commits: 1, tasks: [{ attempts: 1 }] });
    expect(practice()).toContain("# done: a\n");
  });

  it("the kept output is saved when later attempts are worse", async () => {
    const result = await run(
      steps(
        (ws) => did(ws, "a"),
        (ws) => did(ws, "broken"),
        () => failing("max_turns"),
      ),
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
    expect(practice()).toContain("# done: a\n");
    const gates = gatesOf(result.jobId);
    expect(gates.at(-1)).toMatchObject({ ok: true, warnings: 1 });
  });

  it("a hard problem still fails the task when nothing was kept", async () => {
    const broken = (ws: Workspace) => did(ws, "broken");
    const result = await run(steps(broken, broken, broken));
    expect(result.tasks[0]).toMatchObject({ status: "failed", error: { code: "gates" } });
  });

  it("nothing to save after every attempt ends with the op's own error", async () => {
    const none = (ws: Workspace) => did(ws, "x");
    const result = await run(steps(none, none, none));
    expect(result.tasks[0]).toMatchObject({
      status: "failed",
      attempts: 3,
      error: { code: "no_sources", message: "nothing was found" },
    });
    expect(result.commits).toBe(0);
  });

  it("a check that breaks is a problem with the output, not a crash", async () => {
    const result = await run(
      steps(
        (ws) => did(ws, "crash"),
        (ws) => did(ws, "a", "b"),
      ),
    );
    expect(result).toMatchObject({ status: "succeeded", tasks: [{ attempts: 2 }] });
  });
});

describe("work a failed run left behind", { timeout: 60_000 }, () => {
  it.each<[AgentErrorCode, number]>([
    ["budget_exceeded", 1],
    ["max_turns", 1],
    ["protocol", 1],
    // These three may try again; the later attempts do nothing.
    ["timeout", 3],
    ["structured_output_missing", 3],
    ["agent_failed", 3],
  ])("%s saves what passed", async (code, attempts) => {
    const result = await run(
      steps(
        (ws) => {
          did(ws, "a");
          return failing(code);
        },
        () => failing(code),
        () => failing(code),
      ),
    );
    expect(result).toMatchObject({ status: "succeeded", commits: 1, tasks: [{ attempts }] });
    expect(practice()).toContain("# done: a\n");
    expect(await stagingLeft(dirs)).toEqual([]);
  });

  it("an agent that breaks the event order still leaves the pages it opened", async () => {
    const inner = steps((ws) => did(ws, "a"));
    const adapter: AgentAdapter = {
      ...inner,
      async *run(spec, signal) {
        for await (const event of inner.run(spec, signal)) if (event.type !== "done") yield event;
      },
    };
    const result = await run(adapter);
    expect(result).toMatchObject({ status: "succeeded", commits: 1 });
  });

  it("everything done before the failure is a plain success", async () => {
    const result = await run(
      steps((ws) => {
        did(ws, "a", "b");
        return failing("timeout");
      }),
    );
    expect(result).toMatchObject({ status: "succeeded", tasks: [{ attempts: 1 }] });
    expect(gatesOf(result.jobId).at(-1)).toMatchObject({ warnings: 0 });
  });

  it("a usage limit in one task saves both tasks' work and stops the job", async () => {
    const inner = workspaceAgent((ws) => {
      did(ws, "a");
      return ws.spec.prompt.includes(OTHER) ? [usageEvent(0.1)] : failing("usage_limited");
    });
    const adapter: AgentAdapter = {
      ...inner,
      async *run(spec, signal) {
        // The other task is still running when the limit stops it.
        if (spec.prompt.includes(OTHER) && signal?.aborted !== true) {
          await new Promise((resolve) => signal?.addEventListener("abort", resolve));
        }
        yield* inner.run(spec, signal);
      },
    };
    const result = await run(adapter, { nodes: [NODE, OTHER, "breathing-overview"] });
    expect(result).toMatchObject({
      status: "failed",
      exitCode: 1,
      commits: 2,
      stop: { code: "usage_limited" },
    });
    expect(result.tasks.map(({ status }) => status)).toEqual([
      "succeeded",
      "succeeded",
      "cancelled",
    ]);
    expect(practice()).toContain("# done: a\n");
    expect(practice(OTHER)).toContain("# done: a\n");
  });

  it("the user's stop saves nothing, also not what an earlier attempt kept", async () => {
    const before = await snapshot(temp.rigDir);
    const controller = new AbortController();
    const adapter = steps(
      (ws) => did(ws, "a"),
      (ws) => {
        did(ws, "b");
        controller.abort();
        return [usageEvent(0.1)];
      },
    );
    const result = await run(adapter, {}, { signal: controller.signal });
    expect(result).toMatchObject({ status: "cancelled", commits: 0 });
    expect(await snapshot(temp.rigDir)).toEqual(before);
    expect(await temp.git("status", "--porcelain")).toBe("");
  });

  it("an isolation violation saves nothing", async () => {
    const before = await snapshot(temp.rigDir);
    const adapter = steps(
      (ws) => did(ws, "a"),
      (ws) => {
        did(ws, "b");
        return failing("isolation_violation");
      },
    );
    const result = await run(adapter);
    expect(result).toMatchObject({ commits: 0, stop: { code: "isolation_violation" } });
    expect(verified).toHaveLength(1);
    expect(await snapshot(temp.rigDir)).toEqual(before);
  });

  it("an op that doesn't ask for it loses the attempt, as before", async () => {
    const { savesPartialWork: _, ...plain } = op;
    const adapter = steps((ws) => {
      did(ws, "a");
      return failing("max_turns");
    });
    const env = testEnv(temp, dirs, { adapter });
    const result = await runJob(plain, temp.rigDir, { open: false }, {}, env);
    expect(result.tasks[0]).toMatchObject({ status: "failed", error: { code: "max_turns" } });
  });
});

describe("access chosen per run", { timeout: 60_000 }, () => {
  it("an open run gets the open web and the avoided sites, and no source", async () => {
    const pageTool = vi.fn(async (_setup: unknown) => ({
      endpoint: { url: "http://127.0.0.1:9/mcp", token: "t".repeat(43) },
      close: async () => {},
    }));
    const adapter = steps((ws) => {
      expect(existsSync(join(ws.dir, "start-pages.md"))).toBe(false);
      did(ws, "a", "b");
    });
    await run(adapter, {}, { pageTool });
    expect(adapter.calls[0]?.profile).toMatchObject({
      localSources: [],
      mcpServers: [],
      web: { fetchDomains: [], open: true, deniedDomains: ["example.net"] },
    });
    expect(pageTool.mock.calls[0]?.[0]).toMatchObject({ blocked: ["example.net"] });
    expect(verified[0]?.avoid).toEqual(["example.net"]);
  });

  it("a closed run gets the policy its op narrowed, everywhere", async () => {
    const policies: SourcePolicy[] = [];
    const base = testEnv(temp, dirs);
    const adapter = steps((ws) => did(ws, "a", "b"));
    await run(
      adapter,
      { open: false },
      {
        readers: (setup) => {
          policies.push(setup.policy);
          return base.readers(setup);
        },
      },
    );
    expect(adapter.calls[0]?.profile.web).toEqual({
      fetchDomains: [],
      search: false,
      open: false,
      deniedDomains: ["example.net"],
    });
    expect(adapter.calls[0]?.profile.localSources).toHaveLength(1);
    expect(policies.length).toBeGreaterThan(0);
    for (const policy of policies) expect(policy.web).toEqual({ domains: [], search: false });
  });

  it("an open run still needs every source the course names", async () => {
    const problem = /coaching-notes/;
    await expect(run(steps(), {}, { registry: {} })).rejects.toThrow(problem);
    const env = testEnv(temp, dirs, { adapter: steps(), registry: {} });
    const dry = await dryRunJob(op, temp.rigDir, {}, {}, env);
    expect(dry).toMatchObject({ exitCode: 3 });
    expect(dry.problems.join()).toMatch(problem);
  });

  it("a dry run describes the chosen profile", async () => {
    const adapter = steps();
    const describe = vi.spyOn(adapter, "describe");
    const env = testEnv(temp, dirs, { adapter });
    await dryRunJob(op, temp.rigDir, {}, {}, env);
    expect(describe.mock.calls[0]?.[0].profile.web).toMatchObject({
      open: true,
      deniedDomains: ["example.net"],
    });
  });
});

it("a page is opened once per task, over all attempts, without the avoided sites", async () => {
  const openPage = vi.fn(async (url: string) => ({
    text: "x",
    finalUrl: url,
    mediaType: "text/plain",
    hops: [],
  }));
  const opening: AgentOpDefinition<Args> = {
    ...op,
    async verify(ctx, task, input) {
      await input.openPage("https://docs.example.com/a");
      return (op.verify as NonNullable<typeof op.verify>)(ctx, task, input);
    },
  };
  const env = testEnv(temp, dirs, {
    adapter: steps(
      (ws) => did(ws, "a"),
      (ws) => did(ws, "b"),
    ),
    openPage,
    pageTool: async () => ({
      endpoint: { url: "http://127.0.0.1:9/mcp", token: "t".repeat(43) },
      close: async () => {},
    }),
  });
  await runJob(opening, temp.rigDir, {}, {}, env);
  expect(verified).toHaveLength(2);
  expect(openPage).toHaveBeenCalledTimes(1);
  expect(openPage.mock.calls[0]).toMatchObject([
    "https://docs.example.com/a",
    { blocked: ["example.net"] },
  ]);
}, 60_000);

it("the agent may never write sources.yaml, checked before the op's own check", async () => {
  const result = await run(
    steps(
      (ws) =>
        ws.write("done.json", JSON.stringify({ [`nodes/${NODE}/sources.yaml`]: "records: []" })),
      (ws) => did(ws, "a", "b"),
    ),
  );
  expect(result.tasks[0]?.attempts).toBe(2);
  expect(verified).toHaveLength(1);
}, 60_000);
