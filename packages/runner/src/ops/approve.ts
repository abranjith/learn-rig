import {
  type ApplyChangeSetResult,
  type ApproveArgs,
  applyChangeSet,
  approveArgsSchema,
  CURRICULUM_FILE,
  describeChange,
  NODES_DIR,
  type Rig,
} from "@learn-rig/contract";
import { isScalar, parseDocument } from "yaml";
import { readBlob } from "../git/history.js";
import { headCommit, type Repo } from "../git/repo.js";
import type { DeterministicOpDefinition, OpProblem, TaskPlan } from "./types.js";

/**
 * `rig approve <rig>` (FEAT-005 TASK-002): approves a proposed curriculum, or applies its
 * pending change set, deterministically and in one commit. Renamed nodes' folders move byte
 * for byte, so layer hashes, and the learner flags tied to them, are unchanged.
 */

/** What approving the committed rig would do. */
export type ApprovalPlan =
  | { readonly kind: "approve"; readonly text: string }
  | {
      readonly kind: "apply";
      readonly text: string;
      readonly result: ApplyChangeSetResult;
      /** Every file under the renamed nodes' old folders at HEAD (`from` → `to` paths). */
      readonly moves: readonly { readonly from: string; readonly to: string }[];
    }
  | { readonly kind: "nothing" };

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** Reads a committed rig file exactly (BOM and line endings kept); throws when not UTF-8. */
export async function readExact(
  repo: Repo,
  commit: string,
  path: string,
): Promise<string | undefined> {
  const bytes = await readBlob(repo, commit, path);
  return bytes === undefined ? undefined : utf8.decode(bytes);
}

/** The files to move for each rename: every committed file under `nodes/<from>/`. */
export function movesFor(
  rig: Rig,
  renames: readonly { readonly from: string; readonly to: string }[],
): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (const rename of renames) {
    const prefix = `${NODES_DIR}/${rename.from}/`;
    for (const file of rig.files) {
      if (file.startsWith(prefix)) {
        out.push({ from: file, to: `${NODES_DIR}/${rename.to}/${file.slice(prefix.length)}` });
      }
    }
  }
  return out;
}

/** Works out what to approve from the committed rig and its `curriculum.yaml` text. */
export function planApproval(rig: Rig | undefined, text: string | undefined): ApprovalPlan {
  const curriculum = rig?.curriculum;
  if (rig === undefined || curriculum === undefined || text === undefined) {
    return { kind: "nothing" };
  }
  if (curriculum.status === "proposed") {
    return { kind: "approve", text };
  }
  if (curriculum.pendingChangeSet === undefined) {
    return { kind: "nothing" };
  }
  const result = applyChangeSet(text, curriculum);
  return { kind: "apply", text, result, moves: movesFor(rig, result.renames) };
}

/** `curriculum.yaml` with only the `status` value set to `approved`; every other byte kept. */
export function approveStatus(text: string): string {
  const doc = parseDocument(text);
  const node = doc.get("status", true);
  if (!isScalar(node) || !node.range) {
    throw new Error("curriculum.yaml has no plain `status` value to set");
  }
  return `${text.slice(0, node.range[0])}approved${text.slice(node.range[1])}`;
}

/** One line per problem of a change set that cannot be applied. */
function problemLines(result: ApplyChangeSetResult): string[] {
  return result.diagnostics.map(
    (d) =>
      `  ${d.file}${d.line === undefined ? "" : `:${d.line}`} ${d.field} ${d.code}: ${d.message}`,
  );
}

async function loadPlan(
  repo: Repo,
  commit: string | null,
  rig: Rig | undefined,
): Promise<ApprovalPlan> {
  if (commit === null || rig === undefined) {
    return { kind: "nothing" };
  }
  return planApproval(rig, await readExact(repo, commit, CURRICULUM_FILE));
}

function planOf(task: TaskPlan): ApprovalPlan {
  return task.data as ApprovalPlan;
}

export const approveOp: DeterministicOpDefinition<ApproveArgs> = {
  name: "approve",
  version: "1.0.0",
  mode: "deterministic",
  argsSchema: approveArgsSchema,
  requiresApproved: false,
  // Ids were assigned when the change set was written; moved files keep their exact bytes.
  exactWrites: true,
  async checkRepo({ repo, rig }): Promise<readonly OpProblem[]> {
    const commit = await headCommit(repo);
    const plan = await loadPlan(repo, commit, rig).catch(() => undefined);
    if (plan?.kind !== "apply" || commit === null) {
      return [];
    }
    const problems: OpProblem[] = [];
    for (const move of plan.moves) {
      try {
        await readExact(repo, commit, move.from);
      } catch {
        problems.push({
          exitCode: 3,
          message: `cannot move ${move.from}: it is not UTF-8 text; move nodes/${move.from.split("/")[1]}/ by hand with \`git mv\`, then approve again`,
        });
      }
    }
    return problems;
  },
  async planTasks(ctx) {
    const plan = await loadPlan(ctx.repo, ctx.headCommit, ctx.head);
    if (plan.kind === "apply") {
      const nodes = new Set<string>();
      for (const rename of plan.result.renames) {
        nodes.add(rename.from);
        nodes.add(rename.to);
      }
      return [{ id: "approve", scope: "change-set", nodes: [...nodes].sort(), data: plan }];
    }
    return [{ id: "approve", scope: "curriculum", nodes: [], data: plan }];
  },
  async apply(ctx, task) {
    const plan = planOf(task);
    if (plan.kind === "nothing") {
      return { writes: {}, message: "nothing to approve" };
    }
    if (plan.kind === "approve") {
      return { writes: { [CURRICULUM_FILE]: approveStatus(plan.text) }, message: "curriculum" };
    }
    if (plan.result.diagnostics.length > 0) {
      throw new Error(
        `the pending change set cannot be applied:\n${problemLines(plan.result).join("\n")}`,
      );
    }
    const commit = ctx.headCommit;
    if (commit === null) {
      throw new Error("the rig has no commits");
    }
    const writes: Record<string, string | null> = { [CURRICULUM_FILE]: plan.result.text };
    for (const move of plan.moves) {
      const content = await readExact(ctx.repo, commit, move.from);
      if (content === undefined) {
        throw new Error(`${move.from} is missing at HEAD`);
      }
      writes[move.to] = content;
      writes[move.from] = null;
    }
    const count = ctx.head?.curriculum?.pendingChangeSet?.changes.length ?? 0;
    return {
      writes,
      message: `change set (${count} change${count === 1 ? "" : "s"})`,
    };
  },
  async describeDryRun(ctx, tasks) {
    const lines: string[] = [];
    for (const task of tasks) {
      const plan = planOf(task);
      if (plan.kind === "nothing") {
        lines.push("the curriculum is already approved; nothing to approve");
      } else if (plan.kind === "approve") {
        lines.push("would approve the proposed curriculum (status: approved)");
      } else if (plan.result.diagnostics.length > 0) {
        lines.push("the pending change set cannot be applied:", ...problemLines(plan.result));
      } else {
        lines.push("would apply the pending change set:");
        for (const change of ctx.head?.curriculum?.pendingChangeSet?.changes ?? []) {
          lines.push(`  ${describeChange(change)}`);
        }
        for (const rename of plan.result.renames) {
          lines.push(`would move nodes/${rename.from}/ to nodes/${rename.to}/`);
        }
      }
    }
    return lines;
  },
};
