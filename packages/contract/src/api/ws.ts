import { z } from "zod";
import { jobLogEventSchema } from "../schemas/job-log.js";
import { jobSchema, terminalSizeSchema } from "./jobs.js";

export const wsClientMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("auth"), token: z.string().min(1).max(128) }),
  z.strictObject({ type: z.literal("input"), data: z.string().max(4096) }),
  terminalSizeSchema.extend({ type: z.literal("resize") }),
]);
export const wsServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("snapshot"),
    job: jobSchema,
    output: z.string(),
    truncated: z.boolean(),
    events: z.array(jobLogEventSchema),
  }),
  z.object({ type: z.literal("output"), data: z.string() }),
  z.object({ type: z.literal("event"), event: jobLogEventSchema }),
  z.object({ type: z.literal("status"), job: jobSchema }),
  z.object({ type: z.literal("error"), code: z.string(), message: z.string() }),
]);
export type WsClientMessage = z.infer<typeof wsClientMessageSchema>;
export type WsServerMessage = z.infer<typeof wsServerMessageSchema>;
