import {
  contentHashSchema,
  contentIdSchema,
  type FlagTarget,
  flagDataSchema,
  flagTargetSchema,
  rigUuidSchema,
} from "@learn-rig/contract";
import { z } from "zod";
import type { Clock, LearnerDatabase } from "../db/open.js";
import { progressEvent } from "../db/schema.js";
import { localDay } from "./local-day.js";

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
    data: z.strictObject({}).default({}),
  }),
]);

export function flagTargetColumns(target: FlagTarget) {
  return {
    level: "level" in target ? target.level : null,
    bridgeId: "bridgeId" in target ? target.bridgeId : null,
    blockId: "blockId" in target ? target.blockId : null,
    itemId: "itemId" in target ? target.itemId : null,
  };
}

/** Append one validated event. Callers can include this write in their own transaction. */
export function appendProgressEvent(
  database: LearnerDatabase,
  input: unknown,
  clock: Clock,
): number {
  const event = progressEventInputSchema.parse(input);
  const occurredAt = new Date(clock());
  const setting = database.sqlite
    .prepare<[], { dayStartsAtHour: number }>(
      "SELECT day_starts_at_hour AS dayStartsAtHour FROM learner_setting WHERE id = 1",
    )
    .get();
  if (!setting) throw new Error("learner settings row is missing");
  const columns =
    event.type === "content_flagged"
      ? {
          nodeId: event.nodeId,
          contentHash: event.contentHash,
          ...flagTargetColumns(event.target),
        }
      : { refEventId: event.refEventId };
  return database.db
    .insert(progressEvent)
    .values({
      ...columns,
      type: event.type,
      rigUuid: event.rigUuid,
      occurredAt,
      localDay: localDay(occurredAt, setting.dayStartsAtHour),
      dataVersion: 1,
      data: event.data,
    })
    .returning({ id: progressEvent.id })
    .get().id;
}
