import {
  contentHashSchema,
  contentIdSchema,
  type FlagTarget,
  flagDataSchema,
  flagTargetSchema,
  rigUuidSchema,
  ulidSchema,
} from "@learn-rig/contract";
import { z } from "zod";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { progressEvent } from "../db/schema.js";
import { localDay } from "./local-day.js";

const level = z.number().int().min(0).max(4);
const empty = z.strictObject({}).default({});

/** One option id list: what the learner chose. */
const choice = z.array(contentIdSchema).min(1).max(6);

export const answerDataSchema = z.strictObject({
  correct: z.boolean(),
  choice,
  context: z.literal("follow_up"),
});
export const ratingDataSchema = z.strictObject({
  rating: z.number().int().min(1).max(4),
  combo: z.number().int().min(1).max(3),
});
export const runStartedDataSchema = z.strictObject({ item_count: z.number().int().min(1) });

const progressEventInputSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("content_flagged"),
    rigUuid: rigUuidSchema,
    nodeId: contentIdSchema,
    target: flagTargetSchema,
    contentHash: contentHashSchema,
    data: flagDataSchema,
  }),
  z.strictObject({
    type: z.literal("flag_dismissed"),
    rigUuid: rigUuidSchema,
    refEventId: z.number().int().positive(),
    data: empty,
  }),
  z.strictObject({
    type: z.literal("layer_read"),
    rigUuid: rigUuidSchema,
    nodeId: contentIdSchema,
    level,
    contentHash: contentHashSchema,
    data: empty,
  }),
  z.strictObject({
    type: z.literal("question_answered"),
    rigUuid: rigUuidSchema,
    nodeId: contentIdSchema,
    level,
    itemId: contentIdSchema,
    bridgeId: contentIdSchema.nullable().default(null),
    contentHash: contentHashSchema,
    data: answerDataSchema,
  }),
  z.strictObject({
    type: z.literal("layer_questions_reset"),
    rigUuid: rigUuidSchema,
    nodeId: contentIdSchema,
    level,
    data: empty,
  }),
  z.strictObject({
    type: z.literal("review_run_started"),
    runId: ulidSchema,
    data: runStartedDataSchema,
  }),
  z.strictObject({
    type: z.literal("review_rated"),
    rigUuid: rigUuidSchema,
    nodeId: contentIdSchema,
    level: level.nullable().default(null),
    itemId: contentIdSchema,
    runId: ulidSchema,
    data: ratingDataSchema,
  }),
  z.strictObject({
    type: z.literal("review_run_finished"),
    runId: ulidSchema,
    data: empty,
  }),
]);
export type ProgressEventInput = z.input<typeof progressEventInputSchema>;

export function flagTargetColumns(target: FlagTarget) {
  return {
    level: "level" in target ? target.level : null,
    bridgeId: "bridgeId" in target ? target.bridgeId : null,
    blockId: "blockId" in target ? target.blockId : null,
    itemId: "itemId" in target ? target.itemId : null,
  };
}

function columns(event: z.output<typeof progressEventInputSchema>) {
  switch (event.type) {
    case "content_flagged":
      return {
        rigUuid: event.rigUuid,
        nodeId: event.nodeId,
        contentHash: event.contentHash,
        ...flagTargetColumns(event.target),
      };
    case "flag_dismissed":
      return { rigUuid: event.rigUuid, refEventId: event.refEventId };
    case "layer_read":
      return {
        rigUuid: event.rigUuid,
        nodeId: event.nodeId,
        level: event.level,
        contentHash: event.contentHash,
      };
    case "question_answered":
      return {
        rigUuid: event.rigUuid,
        nodeId: event.nodeId,
        level: event.level,
        itemId: event.itemId,
        bridgeId: event.bridgeId,
        contentHash: event.contentHash,
      };
    case "layer_questions_reset":
      return { rigUuid: event.rigUuid, nodeId: event.nodeId, level: event.level };
    case "review_rated":
      return {
        rigUuid: event.rigUuid,
        nodeId: event.nodeId,
        level: event.level,
        itemId: event.itemId,
        runId: event.runId,
      };
    case "review_run_started":
    case "review_run_finished":
      return { runId: event.runId };
  }
}

/** The learning day of a moment, by the learner's `day_starts_at_hour`. */
export function learningDay(database: LearnerDatabase, at: number): string {
  const setting = database.sqlite
    .prepare<[], { dayStartsAtHour: number }>(
      "SELECT day_starts_at_hour AS dayStartsAtHour FROM learner_setting WHERE id = 1",
    )
    .get();
  if (!setting) throw new Error("learner settings row is missing");
  return localDay(new Date(at), setting.dayStartsAtHour);
}

/** Append one validated event. Callers can include this write in their own transaction. */
export function appendProgressEvent(
  database: LearnerDatabase,
  input: unknown,
  clock: Clock,
): number {
  const event = progressEventInputSchema.parse(input);
  const at = clock();
  return database.db
    .insert(progressEvent)
    .values({
      ...columns(event),
      type: event.type,
      occurredAt: new Date(at),
      localDay: learningDay(database, at),
      dataVersion: 1,
      data: event.data,
    })
    .returning({ id: progressEvent.id })
    .get().id;
}
