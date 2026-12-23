import type { Rig, SourcePolicy } from "@learn-rig/contract";
import type { SourceRegistry } from "@learn-rig/contract/node";
import type { AgentOpDefinition, LocalFolder, OpCapabilities, OpContext } from "./types.js";

/**
 * What one job of an agent op may use. An op may choose per run, from its arguments and the
 * committed course (`research` has an open and a closed run, and so does `revise`), so everything
 * that grants access asks here, never `op.capabilities` itself.
 */

type AccessOp<Args> = Pick<
  AgentOpDefinition<Args>,
  "capabilities" | "capabilitiesFor" | "sourcePolicy" | "policyFor" | "avoidedSites"
>;

/** What `policyFor` and `avoidedSites` see: also known before the job starts. */
export type AccessContext<Args> = Pick<OpContext<Args>, "args" | "head">;

export function capabilitiesOf<Args>(op: AccessOp<Args>, ctx: AccessContext<Args>): OpCapabilities {
  return op.capabilitiesFor?.(ctx) ?? op.capabilities;
}

/** The course's own policy: the rig's at HEAD, else the op's (an op that creates the rig). */
export function coursePolicy<Args>(
  op: AccessOp<Args>,
  args: Args,
  rig: Rig | undefined,
): SourcePolicy | undefined {
  return rig?.manifest.sourcePolicy ?? op.sourcePolicy?.({ args });
}

/** The policy this run works under: the course's, narrowed by the op when it wants. */
export function effectivePolicy<Args>(
  op: AccessOp<Args>,
  ctx: AccessContext<Args>,
): SourcePolicy | undefined {
  const policy = coursePolicy(op, ctx.args, ctx.head);
  return policy === undefined ? undefined : (op.policyFor?.(ctx, policy) ?? policy);
}

/** The local sources a run may read; none unless it is one that uses the course's own sources. */
export function localFolders<Args>(
  op: AccessOp<Args>,
  ctx: AccessContext<Args>,
  registry: SourceRegistry,
): LocalFolder[] {
  if (!capabilitiesOf(op, ctx).sources) {
    return [];
  }
  return (effectivePolicy(op, ctx)?.local ?? []).flatMap((id) => {
    const entry = Object.hasOwn(registry, id) ? registry[id] : undefined;
    return entry?.type === "local" ? [{ id, root: entry.root }] : [];
  });
}

/** Sites the learner blocked: no run contacts them. */
export function avoidedSites<Args>(op: AccessOp<Args>, ctx: AccessContext<Args>): string[] {
  return [...(op.avoidedSites?.(ctx) ?? ctx.head?.research?.avoid ?? [])];
}
