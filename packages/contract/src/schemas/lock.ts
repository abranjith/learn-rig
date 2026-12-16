import { z } from "zod";

/** The holder of a rig lock. A foreign host's process cannot be checked locally. */
export const lockInfoSchema = z.strictObject({
  pid: z.number().int().positive(),
  hostname: z.string(),
  jobId: z.string(),
  op: z.string(),
  startedAt: z.string(),
});
export type LockInfo = z.infer<typeof lockInfoSchema>;
