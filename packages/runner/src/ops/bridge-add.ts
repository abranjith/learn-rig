import {
  type BridgeAddArgs,
  bridgeAddArgsSchema,
  levelId,
  type PhaseDef,
  RIG_MANIFEST_FILE,
  type Rig,
} from "@learn-rig/contract";
import { appendToTopLevelList } from "./manifest-edit.js";
import type { DeterministicOpDefinition, TaskPlan } from "./types.js";

/**
 * `rig bridge add <rig> <bridge> --label <text>` (FEAT-005 TASK-003): declares a new bridge in
 * `rig.yaml` and queues its overlays as author phases for the levels already authored, so the
 * phase plan (`rig next`, FEAT-006) picks them up. Works on a proposed curriculum too (D7).
 */

/** The bridge to declare and the phases to queue. */
export interface BridgePlan {
  readonly bridge: { readonly id: string; readonly label: string; readonly familiar: string };
  readonly phases: readonly PhaseDef[];
}

/** Levels (0-based, ascending) with at least one layer of an active node. */
export function authoredLevels(rig: Rig): number[] {
  const active = new Set<string>();
  for (const track of rig.curriculum?.tracks ?? []) {
    for (const node of track.nodes) {
      if (!node.retired && !track.retired) {
        active.add(node.id);
      }
    }
  }
  const levels = new Set<number>();
  for (const [folder, content] of rig.content) {
    if (active.has(folder)) {
      for (const layer of content.layers) {
        levels.add(layer.level);
      }
    }
  }
  return [...levels].sort((a, b) => a - b);
}

/** `base`, or `base-2`, `base-3`, … when taken. */
function freeId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) {
    return base;
  }
  for (let n = 2; ; n += 1) {
    const id = `${base}-${n}`;
    if (!taken.has(id)) {
      return id;
    }
  }
}

/** Works out what `bridge add` would write. Pure. */
export function planBridge(rig: Rig, args: BridgeAddArgs): BridgePlan {
  const taken = new Set(rig.manifest.phases.map((phase) => phase.id));
  const phases: PhaseDef[] = [];
  for (const level of authoredLevels(rig)) {
    const id = freeId(`bridge-${args.bridge}-l${level}`, taken);
    taken.add(id);
    phases.push({
      id,
      title: `${args.label} bridge, ${levelId(level)}`,
      op: "author",
      args: { level: levelId(level), bridgesOnly: true },
    });
  }
  return {
    bridge: { id: args.bridge, label: args.label, familiar: args.familiar ?? args.label },
    phases,
  };
}

function planOf(task: TaskPlan): BridgePlan {
  return task.data as BridgePlan;
}

export const bridgeAddOp: DeterministicOpDefinition<BridgeAddArgs> = {
  name: "bridge-add",
  version: "1.0.0",
  mode: "deterministic",
  argsSchema: bridgeAddArgsSchema,
  // D7: declaring a bridge changes only rig.yaml and is useful before approval.
  requiresApproved: false,
  checkArgs(args, rig) {
    return rig?.manifest.bridges.some((bridge) => bridge.id === args.bridge) === true
      ? [`bridge \`${args.bridge}\` is already declared`]
      : [];
  },
  async planTasks(ctx) {
    if (ctx.head === undefined) {
      throw new Error("the rig is not committed yet");
    }
    return [
      {
        id: "bridge-add",
        scope: `bridge:${ctx.args.bridge}`,
        nodes: [],
        data: planBridge(ctx.head, ctx.args),
      },
    ];
  },
  async apply(ctx, task) {
    const plan = planOf(task);
    const text = await ctx.readHead(RIG_MANIFEST_FILE);
    if (text === undefined) {
      throw new Error("rig.yaml is missing at HEAD");
    }
    let next = appendToTopLevelList(text, "bridges", [plan.bridge]);
    next = appendToTopLevelList(next, "phases", plan.phases);
    return { writes: { [RIG_MANIFEST_FILE]: next }, message: `declare bridge ${plan.bridge.id}` };
  },
  async describeDryRun(_ctx, tasks) {
    const lines: string[] = [];
    for (const task of tasks) {
      const plan = planOf(task);
      lines.push(
        `would declare bridge ${plan.bridge.id} (label "${plan.bridge.label}", familiar "${plan.bridge.familiar}")`,
      );
      lines.push(...describePhases(plan));
    }
    return lines;
  },
};

/** What the plan queues, one line each; or why nothing is queued. */
export function describePhases(plan: BridgePlan): string[] {
  return plan.phases.length === 0
    ? ["no layers are authored yet: overlays will be written with each layer"]
    : plan.phases.map((phase) => `queued phase ${phase.id}: ${phase.title}`);
}
