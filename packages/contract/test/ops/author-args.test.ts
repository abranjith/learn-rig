import { expect, it } from "vitest";
import { authorArgsSchema, nextArgsSchema } from "../../src/index.js";

it("validates author scope, phase and limit with strict keys", () => {
  expect(
    authorArgsSchema.parse({ level: "L4", tracks: ["one", "two"], phase: "first", limit: 500 }),
  ).toMatchObject({ bridgesOnly: false, regenerate: false, limit: 500 });
  for (const input of [
    {},
    { level: "L5" },
    { level: "L0", node: "x", tracks: ["one"] },
    { level: "L0", tracks: [] },
    { level: "L0", limit: 501 },
    { level: "L0", extra: true },
  ]) {
    expect(authorArgsSchema.safeParse(input).success).toBe(false);
  }
  expect(nextArgsSchema.safeParse({ limit: 1 }).success).toBe(true);
  expect(nextArgsSchema.safeParse({ limit: 1.5 }).success).toBe(false);
  expect(nextArgsSchema.safeParse({ level: "L0" }).success).toBe(false);
});
