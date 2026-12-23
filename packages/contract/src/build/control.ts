import { z } from "zod";

/** What anyone may change while a build runs: `<home>/builds/<build id>.json`. */
export const buildControlSchema = z.strictObject({
  v: z.literal(1),
  rigUuid: z.uuid(),
  pauseAfterPart: z.boolean(),
});
export type BuildControl = z.infer<typeof buildControlSchema>;
