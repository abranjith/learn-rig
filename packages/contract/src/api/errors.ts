import { z } from "zod";

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    issues: z
      .array(
        z.object({
          path: z.string(),
          message: z.string(),
          /** Stable, such as `plan.topic.unknown`; only where an error says so. */
          code: z.string().optional(),
        }),
      )
      .optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;
export const replayErrorCodeSchema = z.enum(["nothing_to_replay", "replay_not_found"]);
