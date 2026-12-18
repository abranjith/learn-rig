import {
  answerRequestSchema,
  generateQuestionsRequestSchema,
  layerReadRequestSchema,
  questionDrawSchema,
} from "@learn-rig/contract";
import { describe, expect, it } from "vitest";

const hash = `sha256:${"a".repeat(64)}`;

describe("answerRequestSchema", () => {
  it.each([
    [{ itemId: "q-one", choice: ["a"] }, true],
    [{ itemId: "q-one", choice: ["a", "b", "c", "d", "e", "f"] }, true],
    [{ itemId: "q-one", choice: [] }, false],
    [{ itemId: "q-one", choice: ["a", "a"] }, false],
    [{ itemId: "q-one", choice: ["a", "b", "c", "d", "e", "f", "g"] }, false],
    [{ itemId: "q-one", choice: ["a"], correct: true }, false],
    [{ itemId: "Not An Id", choice: ["a"] }, false],
  ])("%j → %s", (input, valid) => {
    expect(answerRequestSchema.safeParse(input).success).toBe(valid);
  });
});

it("needs exactly a content hash to record a read", () => {
  expect(layerReadRequestSchema.safeParse({ contentHash: hash }).success).toBe(true);
  expect(layerReadRequestSchema.safeParse({ contentHash: "sha256:x" }).success).toBe(false);
  expect(layerReadRequestSchema.safeParse({ contentHash: hash, level: 0 }).success).toBe(false);
});

it("defaults generation to two questions and caps it at six", () => {
  expect(generateQuestionsRequestSchema.parse({})).toEqual({ count: 2 });
  expect(generateQuestionsRequestSchema.safeParse({ count: 6 }).success).toBe(true);
  expect(generateQuestionsRequestSchema.safeParse({ count: 0 }).success).toBe(false);
  expect(generateQuestionsRequestSchema.safeParse({ count: 7 }).success).toBe(false);
});

it("accepts a draw with an unanswered and an answered question", () => {
  const question = {
    itemId: "q-one",
    bridgeId: null,
    contentHash: hash,
    prompt: "Which?",
    options: [{ id: "a", text: "This" }],
    multiple: false,
  };
  const draw = {
    items: [
      { ...question, status: "unanswered", last: null },
      {
        ...question,
        itemId: "q-two",
        status: "answered",
        last: { choice: ["a"], correct: true, correctIds: ["a"], explanation: "Because." },
      },
    ],
    poolSize: 2,
    unansweredCount: 1,
    answeredCount: 1,
    flaggedCount: 0,
    personalBest: null,
    replayable: false,
  };
  expect(questionDrawSchema.parse(draw)).toEqual(draw);
  expect(questionDrawSchema.safeParse({ ...draw, poolSize: -1 }).success).toBe(false);
});
