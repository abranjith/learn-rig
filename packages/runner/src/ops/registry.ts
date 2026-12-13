import { revertOp } from "./revert.js";
import { reviewOp } from "./review.js";
import type { OpDefinition } from "./types.js";

/** Every op the runner ships, by name. Later features add theirs here. */
export const OPS: Readonly<Record<string, OpDefinition>> = {
  review: reviewOp as OpDefinition,
  revert: revertOp as OpDefinition,
};

/** The op with this name, or undefined. */
export function getOp(name: string): OpDefinition | undefined {
  return Object.hasOwn(OPS, name) ? OPS[name] : undefined;
}
