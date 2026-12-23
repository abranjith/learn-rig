import { expect, it } from "vitest";
import { OPEN_WEB_OPS } from "../../src/agent/types.js";
import { gradeOp } from "../../src/ops/grade.js";
import { OPS } from "../../src/ops/registry.js";

/** Every op with an agent, and whether it asks for the open web. */
const asking = [...Object.values(OPS), gradeOp].flatMap((op) =>
  "capabilities" in op && op.capabilities.openWeb ? [op] : [],
);

it("only the ops that propose a plan may ever ask for the open web", () => {
  expect(OPEN_WEB_OPS).toEqual(["new", "revise", "research"]);
  for (const op of asking) {
    expect(OPEN_WEB_OPS).toContain(op.name);
    expect(op.capabilities.sources, op.name).toBe(false);
  }
});

// FEAT-024 is the first user; it changes this list.
it("no op asks for it yet", () => {
  expect(asking.map((op) => op.name)).toEqual([]);
});
