import { join } from "node:path";
import { loadRig, validateRig } from "@learn-rig/contract";
import { createFsReader } from "@learn-rig/contract/node";
import { afterEach, describe, expect, it } from "vitest";
import { createClaudeCodeAdapter } from "../../src/adapters/claude-code/adapter.js";
import { planRigFolder, prepareRigFolder } from "../../src/new-rig/prepare.js";
import { approveOp } from "../../src/ops/approve.js";
import { newOp } from "../../src/ops/new.js";
import { researchOp } from "../../src/ops/research.js";
import { reviseOp } from "../../src/ops/revise.js";
import type { RunnerEnv } from "../../src/pipeline/context.js";
import { runJob } from "../../src/pipeline/job.js";
import { startPageTool } from "../../src/sources/page-tool.js";
import { ANY_PUBLIC_HOST, openWebPage } from "../../src/sources/read-web.js";
import { SKILLS_DIR } from "../helpers/designer.js";
import { makeTempRig, type TempRig } from "../helpers/temp-repo.js";
import { type JobDirs, makeJobDirs, testEnv } from "../helpers/test-ops.js";
import { LIVE_MODEL } from "./scenarios.js";

/*
 * Opt-in (`pnpm test:live`, never in CI): the Designer with the real agent (FEAT-005 TASK-010).
 * A neutral, made-up subject with no sources, in a temp folder: `new` proposes a rig that
 * validates, `approve` accepts it; then `revise` on the approved rig commits a pending change
 * set that `approve` applies. A small researched course: the outline rests on pages the agent
 * opened, and its topics get planned sources.
 */

/** The real page tool and page reader, as the command line sets them up. */
const USER_AGENT = "learn-rig/test";
const OPEN_WEB: Pick<RunnerEnv, "pageTool" | "openPage"> = {
  pageTool: (setup) => startPageTool({ ...setup, userAgent: USER_AGENT }),
  openPage: (url, options) =>
    openWebPage(url, { ...options, domains: ANY_PUBLIC_HOST, userAgent: USER_AGENT }),
};

/** The Designer reads its reference files and writes a full topic list: give it room. */
const DESIGN_BUDGET_USD = 3;

let temp: TempRig | undefined;
let dirs: JobDirs | undefined;
afterEach(async () => {
  await temp?.cleanup();
  await dirs?.cleanup();
});

async function freshRig(): Promise<{ rigDir: string; env: ReturnType<typeof testEnv> }> {
  temp = await makeTempRig("swimming-mini", { repo: false });
  dirs = await makeJobDirs();
  const rigDir = join(temp.root, "library", "tea");
  await prepareRigFolder(await planRigFolder(rigDir, { gitInit: "yes", env: temp.env }), {
    env: temp.env,
  });
  const env = testEnv(temp, dirs, { adapter: createClaudeCodeAdapter(), skillsDir: SKILLS_DIR });
  return { rigDir, env };
}

async function loaded(rigDir: string) {
  const result = await loadRig(await createFsReader(rigDir));
  const errors = [
    ...result.diagnostics,
    ...(result.rig === undefined ? [] : validateRig(result.rig)),
  ].filter((d) => d.severity === "error");
  return { rig: result.rig, errors };
}

const NEW_ARGS = (rigDir: string) => ({
  id: "tea",
  topic: "Brewing loose-leaf tea at home",
  goal: "Brew a good cup of any common tea without a recipe",
  time: "15 minutes a day",
  dir: rigDir,
});

describe("live Designer", () => {
  it("new proposes a rig that validates; approve accepts it", async () => {
    const { rigDir, env } = await freshRig();
    const made = await runJob(
      newOp,
      rigDir,
      NEW_ARGS(rigDir),
      { model: LIVE_MODEL, maxBudgetUsd: DESIGN_BUDGET_USD },
      env,
    );
    console.log(
      `LIVE: new status=${made.status} attempts=${made.tasks[0]?.attempts} cost=$${made.costUsd.toFixed(4)} error=${made.tasks[0]?.error?.message ?? "-"}`,
    );
    expect(made).toMatchObject({ status: "succeeded", commits: 1 });

    const message = await temp?.git("-C", rigDir, "log", "-1", "--format=%B");
    expect(message).toContain("Rig-Op: new");
    expect(message).toContain("Rig-Agent: claude-code");

    const { rig, errors } = await loaded(rigDir);
    expect(errors).toEqual([]);
    expect(rig?.curriculum?.status).toBe("proposed");
    for (const track of rig?.curriculum?.tracks ?? []) {
      const active = track.nodes.filter((node) => !node.retired);
      expect(active[0]?.role).toBe("overview");
      expect(active.at(-1)?.role).toBe("boss");
    }

    const approved = await runJob(approveOp, rigDir, {}, {}, env);
    expect(approved).toMatchObject({ status: "succeeded", commits: 1 });
    expect((await loaded(rigDir)).rig?.curriculum?.status).toBe("approved");
  });

  it("a researched course: an outline with references, then sources for its topics", async () => {
    const { rigDir, env } = await freshRig();
    const options = { model: LIVE_MODEL, maxBudgetUsd: DESIGN_BUDGET_USD };
    const web = { ...env, ...OPEN_WEB };
    const args = {
      ...NEW_ARGS(rigDir),
      goal: "Brew one good cup. Keep the course to a single chapter of three topics",
      research: true,
    };
    const made = await runJob(newOp, rigDir, args, options, web);
    console.log(`LIVE: researched new status=${made.status} cost=$${made.costUsd.toFixed(4)}`);
    expect(made).toMatchObject({ status: "succeeded", commits: 1 });
    const outline = await loaded(rigDir);
    expect(outline.errors).toEqual([]);
    expect(outline.rig?.research?.references?.length).toBeGreaterThan(0);

    const found = await runJob(researchOp, rigDir, {}, options, web);
    console.log(`LIVE: research status=${found.status} cost=$${found.costUsd.toFixed(4)}`);
    expect(found.status).toBe("succeeded");
    const { rig, errors } = await loaded(rigDir);
    expect(errors).toEqual([]);
    const planned = [...(rig?.content.values() ?? [])].flatMap((node) => node.planned);
    expect(planned.length).toBeGreaterThan(0);
  });

  it("revise on an approved rig commits a pending change set that approve applies", async () => {
    const { rigDir, env } = await freshRig();
    const options = { model: LIVE_MODEL, maxBudgetUsd: DESIGN_BUDGET_USD };
    expect((await runJob(newOp, rigDir, NEW_ARGS(rigDir), options, env)).status).toBe("succeeded");
    expect((await runJob(approveOp, rigDir, {}, {}, env)).status).toBe("succeeded");
    const before = (await loaded(rigDir)).rig?.curriculum?.tracks[0];
    if (before === undefined) throw new Error("the approved curriculum has no tracks");
    const title = "Compare two brew logs";
    const revised = await runJob(
      reviseOp,
      rigDir,
      {
        note: `Add one concept titled "${title}" to track "${before.id}", just before its boss. Give it a short summary and keep the existing topics.`,
      },
      options,
      env,
    );
    console.log(
      `LIVE: revise status=${revised.status} attempts=${revised.tasks[0]?.attempts} cost=$${revised.costUsd.toFixed(4)} error=${revised.tasks[0]?.error?.message ?? "-"}`,
    );
    expect(revised).toMatchObject({ status: "succeeded", commits: 1 });
    expect((await loaded(rigDir)).rig?.curriculum?.pendingChangeSet).toBeDefined();

    const applied = await runJob(approveOp, rigDir, {}, {}, env);
    expect(applied).toMatchObject({ status: "succeeded", commits: 1 });
    const { rig, errors } = await loaded(rigDir);
    expect(errors).toEqual([]);
    expect(rig?.curriculum?.pendingChangeSet).toBeUndefined();
    const nodes = rig?.curriculum?.tracks.find(({ id }) => id === before.id)?.nodes;
    expect(nodes).toHaveLength(before.nodes.length + 1);
    expect(nodes).toContainEqual(expect.objectContaining({ title, role: "concept" }));
  });
});
