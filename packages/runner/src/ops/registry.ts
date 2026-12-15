import { approveOp } from "./approve.js";
import { authorOp } from "./author.js";
import { bridgeAddOp } from "./bridge-add.js";
import { newOp } from "./new.js";
import { revertOp } from "./revert.js";
import { reviewOp } from "./review.js";
import { reviseOp } from "./revise.js";
import type { OpDefinition } from "./types.js";

/** Every op the runner ships, by name. Later features add theirs here. */
export const OPS: Readonly<Record<string, OpDefinition>> = {
  approve: approveOp as OpDefinition,
  author: authorOp as OpDefinition,
  "bridge-add": bridgeAddOp as OpDefinition,
  new: newOp as OpDefinition,
  review: reviewOp as OpDefinition,
  revise: reviseOp as OpDefinition,
  revert: revertOp as OpDefinition,
};

/** The op with this name, or undefined. */
export function getOp(name: string): OpDefinition | undefined {
  return Object.hasOwn(OPS, name) ? OPS[name] : undefined;
}
