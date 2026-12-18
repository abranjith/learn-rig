import { z } from "zod";
import { contentIdSchema } from "../ids.js";

/** The folder of hand-graded sample answers (Rig Contract 1.2, FEAT-012 D9). */
export const CALIBRATION_DIR = "calibration";
export const MAX_CALIBRATION_CASES = 20;

/** One hand-graded sample answer to a scenario. */
export const calibrationCaseSchema = z.strictObject({
  id: contentIdSchema,
  note: z.string().min(1).max(2000).optional(),
  /** One text per template section; a text may be empty. */
  answer: z.record(contentIdSchema, z.string().max(6000)),
  /** The hand grade: the rubric properties this answer meets. */
  met: z.array(contentIdSchema).default([]),
});
export type CalibrationCase = z.infer<typeof calibrationCaseSchema>;

/** `calibration/<scenario>.yaml`. */
export const calibrationFileSchema = z.strictObject({
  scenario: contentIdSchema,
  cases: z.array(calibrationCaseSchema).min(1).max(MAX_CALIBRATION_CASES),
});
export type CalibrationFileContent = z.infer<typeof calibrationFileSchema>;
