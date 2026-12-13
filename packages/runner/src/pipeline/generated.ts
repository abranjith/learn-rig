import type { Generated } from "@learn-rig/contract";
import type { OpContext } from "../ops/types.js";
import { AGENT_DEFAULT_MODEL } from "./context.js";

/**
 * The provenance an op puts in the front matter it writes (plan §4): which op, agent and
 * model made the file, in which job, and when.
 */
export function generatedFor(
  ctx: Pick<OpContext, "jobId" | "agent" | "model" | "now">,
  op: { readonly name: string; readonly version: string },
): Extract<Generated, { by: "runner" }> {
  return {
    by: "runner",
    op: op.name,
    opVersion: op.version,
    agent: ctx.agent?.adapter ?? "none",
    agentVersion: ctx.agent?.version ?? "none",
    model: ctx.model ?? AGENT_DEFAULT_MODEL,
    job: ctx.jobId,
    at: ctx.now().toISOString(),
  };
}
