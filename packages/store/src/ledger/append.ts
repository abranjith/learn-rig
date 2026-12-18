import {
  contentHashSchema,
  contentIdSchema,
  type FlagTarget,
  flagDataSchema,
  flagTargetSchema,
  REPLAY_SIZE_MAX,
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

const followUpDataSchema = z.strictObject({
  correct: z.boolean(),
  choice,
  context: z.literal("follow_up"),
});
const position = z.number().int().min(1).max(REPLAY_SIZE_MAX);
export const answerDataSchema = z.union([
  followUpDataSchema,
  followUpDataSchema
    .extend({ context: z.literal("replay"), position, of: position })
    .refine((d) => d.position <= d.of),
]);
export const ratingDataSchema = z.strictObject({
  rating: z.number().int().min(1).max(4),
  combo: z.number().int().min(1).max(3),
});
export const runStartedDataSchema = z.strictObject({ item_count: z.number().int().min(1) });
/** A graded scenario round (FEAT-012): the typed copy of the score, linked to its round. */
export const scenarioGradedDataSchema = z
  .strictObject({
    submission_id: z.number().int().positive(),
    round_no: z.union([z.literal(1), z.literal(2)]),
    score: z.number().int().nonnegative(),
    max_score: z.number().int().positive(),
    passed: z.boolean(),
  })
  .refine((data) => data.score <= data.max_score, { message: "score exceeds max_score" });

export const freezeDataSchema = z.strictObject({ covered_day: z.iso.date() });
export const questDataSchema = z.strictObject({
  quest_day: z.iso.date(),
  quest_key: z
    .string()
    .max(64)
    .regex(/^[a-z_]+:\d+$/),
});
const progressEventInputSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("quest_completed"), data: questDataSchema }),
  z.strictObject({ type: z.literal("streak_freeze_used"), data: freezeDataSchema }),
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
  z
    .strictObject({
      type: z.literal("question_answered"),
      rigUuid: rigUuidSchema,
      nodeId: contentIdSchema,
      level,
      itemId: contentIdSchema,
      bridgeId: contentIdSchema.nullable().default(null),
      contentHash: contentHashSchema,
      data: answerDataSchema,
      runId: ulidSchema.optional(),
    })
    .refine((e) => (e.data.context === "replay") === (e.runId !== undefined)),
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
  z.strictObject({
    type: z.literal("scenario_graded"),
    rigUuid: rigUuidSchema,
    nodeId: contentIdSchema,
    itemId: contentIdSchema,
    contentHash: contentHashSchema,
    data: scenarioGradedDataSchema,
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
    case "quest_completed":
      return {};
    case "streak_freeze_used":
      return {};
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
        runId: event.runId ?? null,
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
    case "scenario_graded":
      return {
        rigUuid: event.rigUuid,
        nodeId: event.nodeId,
        itemId: event.itemId,
        contentHash: event.contentHash,
      };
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
