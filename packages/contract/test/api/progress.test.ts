import {
  MASTERY_STATES,
  RUN_SIZE_MAX,
  ratingRequestSchema,
  reviewCardSchema,
  reviewRunParamsSchema,
  reviewRunRequestSchema,
  tierForMastery,
} from "@learn-rig/contract";
import { expect, it } from "vitest";

const rigUuid = "72b1b4b8-a232-4270-87ad-a64eb202e625";

it("orders mastery states from unseen to applied", () => {
  expect(MASTERY_STATES.map(tierForMastery)).toEqual(["none", "bronze", "silver", "gold", "foil"]);
  expect(MASTERY_STATES).toEqual(["unseen", "studied", "checked", "retained", "applied"]);
});

it("bounds run sizes and rejects unknown keys", () => {
  expect(reviewRunRequestSchema.parse({})).toEqual({});
  expect(reviewRunRequestSchema.safeParse({ limit: RUN_SIZE_MAX }).success).toBe(true);
  expect(reviewRunRequestSchema.safeParse({ limit: RUN_SIZE_MAX + 1 }).success).toBe(false);
  expect(reviewRunRequestSchema.safeParse({ limit: 0 }).success).toBe(false);
  expect(reviewRunRequestSchema.safeParse({ rig: "aws-mini" }).success).toBe(false);
  expect(reviewRunRequestSchema.safeParse({ rig: rigUuid, extra: 1 }).success).toBe(false);
});

it("takes ULID run ids only", () => {
  expect(reviewRunParamsSchema.safeParse({ id: "01JZZZZZZZZZZZZZZZZZZZZZZZ" }).success).toBe(true);
  expect(reviewRunParamsSchema.safeParse({ id: "run-1" }).success).toBe(false);
});

it.each([
  [{ itemId: "fc-one", rating: 1 }, true],
  [{ itemId: "fc-one", rating: 4 }, true],
  [{ itemId: "fc-one", rating: 0 }, false],
  [{ itemId: "fc-one", rating: 2.5 }, false],
  [{ itemId: "q-one", choice: ["a", "b"] }, true],
  [{ itemId: "q-one", choice: ["a", "a"] }, false],
  [{ itemId: "q-one", choice: [] }, false],
])("rating %j → %s", (body, valid) => {
  expect(ratingRequestSchema.safeParse({ rigUuid, ...body }).success).toBe(valid);
});

it("distinguishes choice and flashcard review cards", () => {
  const base = {
    rigUuid,
    rigTitle: "Paper",
    itemId: "fc-one",
    nodeId: "topic",
    nodeTitle: "Topic",
    level: null,
    contentHash: `sha256:${"b".repeat(64)}`,
  };
  expect(reviewCardSchema.parse({ ...base, kind: "flashcard", front: "Q", back: "A" }).kind).toBe(
    "flashcard",
  );
  expect(reviewCardSchema.safeParse({ ...base, kind: "flashcard", prompt: "Q" }).success).toBe(
    false,
  );
  expect(reviewCardSchema.safeParse({ ...base, kind: "scenario" }).success).toBe(false);
});
