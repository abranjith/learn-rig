import { flagRequestSchema, flagTargetSchema } from "@learn-rig/contract";
import { expect, it } from "vitest";

const input = {
  nodeId: "topic",
  target: { type: "beat", level: 0, blockId: "first-beat" },
  contentHash: `sha256:${"a".repeat(64)}`,
  reason: "other",
};

it("requires a trimmed note when the reason is Other", () => {
  expect(flagRequestSchema.safeParse(input).success).toBe(false);
  expect(flagRequestSchema.safeParse({ ...input, note: "   " }).success).toBe(false);
  expect(flagRequestSchema.parse({ ...input, note: "  Needs context " }).note).toBe(
    "Needs context",
  );
  expect(flagRequestSchema.safeParse({ ...input, note: "a".repeat(2001) }).success).toBe(false);
});

it("requires the fields for the selected target", () => {
  expect(flagTargetSchema.safeParse({ ...input.target, level: 5 }).success).toBe(false);
  expect(
    flagTargetSchema.safeParse({
      type: "bridge_question",
      bridgeId: "mapping",
      itemId: "check-one",
    }).success,
  ).toBe(true);
  expect(
    flagTargetSchema.safeParse({
      type: "bridge_question",
      bridgeId: "mapping",
      blockId: "check-one",
    }).success,
  ).toBe(false);
});
