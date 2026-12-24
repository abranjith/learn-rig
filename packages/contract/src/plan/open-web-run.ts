import type { JobRequest } from "../api/jobs.js";
import type { OpenWebScope } from "../curriculum/open-web-names.js";
import type { Rig } from "../model.js";
import { applyPlanEdits } from "./edits.js";

export interface OpenWebRun {
  /** The course the names come from: with deeper lessons planned, when that is the first step. */
  readonly rig: Rig;
  readonly scope: OpenWebScope;
}

/**
 * Which names a request would use on the open web (FEAT-030 section 2.4), the same ones the
 * command line asks for. Null when it uses no open web, when learn-rig needs no agreement for it
 * (a note on a plan that isn't approved), or when it can't work, which other checks report. Pure.
 */
export function openWebRun(
  rig: Rig,
  { op, args }: Pick<JobRequest, "op" | "args">,
): OpenWebRun | null {
  const request = { op, args } as Pick<JobRequest, "op" | "args"> as JobRequest;
  if (request.op === "research") {
    const { pending = false, tracks } = request.args;
    return { rig, scope: { for: "sources", pending, chapters: tracks } };
  }
  if (request.op !== "revise" || request.args.noResearch || rig.curriculum?.status !== "approved") {
    return null;
  }
  const { note, deepen } = request.args;
  if (note !== undefined || deepen === undefined) return { rig, scope: { for: "outline" } };
  const { next } = applyPlanEdits(rig, [{ type: "deepen", ...deepen }]);
  return next === undefined ? null : { rig: next, scope: { for: "sources", pending: true } };
}
