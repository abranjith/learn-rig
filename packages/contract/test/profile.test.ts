import { expect, it } from "vitest";
import { profileSchema } from "../src/index.js";

it("bounds challenge wins and recent scores", () => {
  const uuid = "00000000-0000-0000-0000-000000000000";
  const score = { correct: 1, total: 2, at: 1 };
  const recent = {
    rigUuid: uuid,
    nodeId: "topic",
    nodeTitle: "Topic",
    depth: 0,
    best: score,
    last: score,
  };
  const course = profileSchema.shape.rigs.element.shape.challenges;
  expect(course.safeParse({ total: 1, won: 1 }).success).toBe(true);
  expect(course.safeParse({ total: 1, won: 2 }).success).toBe(false);
  for (const count of [0, 3, 4])
    expect(profileSchema.shape.recentBests.safeParse(Array(count).fill(recent)).success).toBe(
      count <= 3,
    );
});
