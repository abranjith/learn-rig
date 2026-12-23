import {
  CONTRACT_VERSION,
  type PlanEdit,
  type PlanEditArgs,
  planEditArgsSchema,
  RIG_MANIFEST_FILE,
  type Rig,
  rangeExcludesBefore,
} from "@learn-rig/contract";
import semver from "semver";
import { isMap, isScalar, parseDocument } from "yaml";
import type { z } from "zod";
import { applyEdits } from "../ids/yaml-text.js";
import type { DeterministicOpDefinition } from "./types.js";

/**
 * `plan-edit` (FEAT-024): small exact changes to a course's plan, in one commit that can be
 * undone. It runs no agent and works on proposed and approved courses.
 */

/** True when the course's range already rules out every version the edit rules out. */
function hasRange(rig: Rig, range: string): boolean {
  const lowest = semver.minVersion(range);
  return lowest !== null && rangeExcludesBefore(rig.manifest.contract, lowest.version);
}

/** The edits that would change something. */
function neededEdits(edits: readonly PlanEdit[], rig: Rig | undefined): PlanEdit[] {
  return rig === undefined ? [] : edits.filter((edit) => !hasRange(rig, edit.range));
}

/** Replaces the value of `contract` and keeps every other byte, also a comment behind it. */
export function setContractRange(text: string, range: string): string {
  const doc = parseDocument(text);
  const node = isMap(doc.contents) ? doc.contents.get("contract", true) : undefined;
  if (doc.errors.length > 0 || !isScalar(node) || !node.range) {
    throw new Error("rig.yaml has no `contract` range to change");
  }
  // A range such as `>=1.3.0` would mean something else to YAML without quotes.
  const value = /^[\^~\d][\w.-]*$/.test(range) ? range : JSON.stringify(range);
  return applyEdits(text, [{ start: node.range[0], end: node.range[1], text: value }]);
}

export const planEditOp: DeterministicOpDefinition<PlanEditArgs> = {
  name: "plan-edit",
  version: "1.0.0",
  mode: "deterministic",
  argsSchema: planEditArgsSchema as z.ZodType<PlanEditArgs>,
  requiresApproved: false,
  preserveWriteText: true,
  checkArgs(args) {
    return args.edits
      .filter(({ range }) => !semver.satisfies(CONTRACT_VERSION, range))
      .map(
        ({ range }) =>
          `the contract range \`${range}\` doesn't include Rig Contract ${CONTRACT_VERSION}, the version this learn-rig reads`,
      );
  },
  async planTasks({ args, head }) {
    return neededEdits(args.edits, head).length === 0
      ? []
      : [{ id: "plan-edit", scope: "rig", nodes: [] }];
  },
  async apply(ctx) {
    let text = await ctx.readHead(RIG_MANIFEST_FILE);
    if (text === undefined) {
      throw new Error("rig.yaml is missing at HEAD");
    }
    const edits = neededEdits(ctx.args.edits, ctx.head);
    for (const { range } of edits) {
      text = setContractRange(text, range);
    }
    return {
      writes: { [RIG_MANIFEST_FILE]: text },
      message: edits.map(({ range }) => `raise the contract range to ${range}`).join(", "),
    };
  },
  async describeDryRun(ctx) {
    return neededEdits(ctx.args.edits, ctx.head).map(
      ({ range }) =>
        `would raise the contract range from ${ctx.head?.manifest.contract} to ${range}`,
    );
  },
};
