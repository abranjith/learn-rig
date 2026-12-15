import {
  type Diagnostic,
  error,
  loadRig,
  RIG_MANIFEST_FILE,
  type Rig,
  type RigReader,
  ROOT_FIELD,
  validateRig,
} from "@learn-rig/contract";
import type { OpContext, OpDefinition, TaskPlan } from "../ops/types.js";

export interface GateRun {
  /** The rig after the task, when it loads. */
  readonly rig?: Rig;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * Runs every gate on the rig as a task would leave it: the loader's checks, the contract gates
 * (id stability against `previous`, citations against the recorded sources) and the op's own.
 */
export async function runGates<Args>(
  op: OpDefinition<Args>,
  ctx: OpContext<Args>,
  task: TaskPlan,
  reader: RigReader,
  context: {
    readonly previous?: Rig;
    readonly recordedSourceIds?: ReadonlyMap<string, ReadonlySet<string>>;
    readonly staleSourceIds?: ReadonlyMap<string, ReadonlySet<string>>;
  },
): Promise<GateRun> {
  if (op.mayRemoveRig === true) {
    const { files } = await reader.list();
    if (!files.some((file) => file.path === RIG_MANIFEST_FILE)) {
      // The result removes the rig itself (a revert of the job that created it).
      return { diagnostics: [] };
    }
  }
  const loaded = await loadRig(reader);
  const diagnostics: Diagnostic[] = [...loaded.diagnostics];
  if (loaded.compatibility === "incompatible") {
    diagnostics.push(
      error(
        "rig.incompatible",
        RIG_MANIFEST_FILE,
        ROOT_FIELD,
        "the result needs a newer learn-rig than this one; keep `contract` and `kinds` as they were",
      ),
    );
  }
  const rig = loaded.rig;
  if (rig === undefined) {
    return { diagnostics };
  }
  diagnostics.push(
    ...validateRig(rig, {
      ...(context.previous === undefined || op.idStability === false
        ? {}
        : { previous: context.previous }),
      ...(context.staleSourceIds === undefined ? {} : { staleSourceIds: context.staleSourceIds }),
      ...(context.recordedSourceIds === undefined
        ? {}
        : { recordedSourceIds: context.recordedSourceIds }),
    }),
  );
  diagnostics.push(...(op.gates?.(ctx, task, rig) ?? []));
  return { rig, diagnostics };
}
