import { z } from "zod";
import { contentIdSchema, rigUuidSchema } from "../ids.js";

/** How a lesson shows its steps: all at once or one at a time (FEAT-019). */
export const lessonModeSchema = z.enum(["scroll", "step"]);
export type LessonMode = z.infer<typeof lessonModeSchema>;
const rigSettings = z.strictObject({ activeBridge: contentIdSchema.nullable() });
export const settingsSchema = z.strictObject({
  theme: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  calmMode: z.boolean(),
  dayStartsAtHour: z.number().int().min(0).max(23),
  lessonMode: lessonModeSchema,
  rigs: z.record(rigUuidSchema, rigSettings),
});
export const settingsPatchSchema = settingsSchema.partial();
export type Settings = z.infer<typeof settingsSchema>;
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;
