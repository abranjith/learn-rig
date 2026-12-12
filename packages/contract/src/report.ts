import { z } from "zod";
import { diagnosticSchema } from "./diagnostics.js";

/** The `rig validate --json` document. */
export const validateReportSchema = z.strictObject({
  ok: z.boolean(),
  rig: z.strictObject({
    path: z.string(),
    id: z.string().optional(),
    uuid: z.string().optional(),
  }),
  compatibility: z.enum(["compatible", "incompatible", "unknown"]),
  against: z
    .strictObject({
      ref: z.string(),
      commit: z.string(),
      /** True when the rig did not exist at that commit, so id stability was not checked. */
      skipped: z.boolean(),
    })
    .optional(),
  counts: z.strictObject({ errors: z.number().int(), warnings: z.number().int() }),
  diagnostics: z.array(diagnosticSchema),
});
export type ValidateReport = z.infer<typeof validateReportSchema>;
