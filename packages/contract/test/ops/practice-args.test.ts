import { expect, it } from "vitest";
import { assessArgsSchema, quizArgsSchema } from "../../src/index.js";

it("validates quiz counts and strict arguments", () => {
  expect(quizArgsSchema.parse({ node: "one", level: "L0" }).count).toBe(2);
  for (const count of [0, 7, 1.5]) {
    expect(quizArgsSchema.safeParse({ node: "one", level: "L0", count }).success).toBe(false);
  }
  expect(quizArgsSchema.safeParse({ node: "one", level: "L0", track: "other" }).success).toBe(
    false,
  );
});

it("limits assess count to scenarios and accepts one scope", () => {
  expect(assessArgsSchema.safeParse({ what: "cards", count: 1 }).success).toBe(false);
  expect(assessArgsSchema.safeParse({ what: "cards", tracks: ["one"], node: "two" }).success).toBe(
    false,
  );
  expect(
    assessArgsSchema.safeParse({ what: "scenarios", count: 6, node: "boss", phase: "phase" })
      .success,
  ).toBe(true);
});
