import { BUILD_STATES, flagReasonSchema } from "@learn-rig/contract";
import { z } from "zod";

export const availabilityValues = [
  "available",
  "invalid",
  "incompatible",
  "missing",
  "unregistered",
] as const;
export const availabilitySchema = z.enum(availabilityValues);
export const discoveredViaValues = ["registered", "root", "library"] as const;
export const discoveredViaSchema = z.enum(discoveredViaValues);
export const curriculumStatusValues = ["proposed", "approved"] as const;
export const curriculumStatusSchema = z.enum(curriculumStatusValues);
export const progressEventTypeValues = [
  "layer_read",
  "question_answered",
  "layer_questions_reset",
  "review_run_started",
  "review_rated",
  "review_run_finished",
  "quest_completed",
  "streak_freeze_used",
  "scenario_graded",
  "content_flagged",
  "flag_dismissed",
] as const;
export const progressEventTypeSchema = z.enum(progressEventTypeValues);
export { flagReasonSchema };
export const flagReasonValues = flagReasonSchema.options;
export const fsrsStateValues = ["new", "learning", "review", "relearning"] as const;
export const fsrsStateSchema = z.enum(fsrsStateValues);
export const scenarioRoundStatusValues = ["pending", "grading", "graded", "failed"] as const;
export const scenarioRoundStatusSchema = z.enum(scenarioRoundStatusValues);
export const jobOriginValues = ["shell", "cli"] as const;
export const jobOriginSchema = z.enum(jobOriginValues);
export const jobStatusValues = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "interrupted",
] as const;
export const jobStatusSchema = z.enum(jobStatusValues);
export const jobDecisionValues = ["pending", "kept", "reverted"] as const;
export const jobDecisionSchema = z.enum(jobDecisionValues);
export const buildStateValues = BUILD_STATES;
export const layerStatusValues = ["draft", "reviewed"] as const;
export const layerStatusSchema = z.enum(layerStatusValues);
export const nodeRoleValues = ["concept", "overview", "boss"] as const;
export const nodeRoleSchema = z.enum(nodeRoleValues);
export const practiceRoleValues = ["follow_up", "flashcard", "scenario"] as const;
export const practiceRoleSchema = z.enum(practiceRoleValues);
export const aliasEntityValues = ["node", "item"] as const;
export const aliasEntitySchema = z.enum(aliasEntityValues);
export const searchDocTypeValues = ["node", "layer", "bridge_entry", "cheat_sheet"] as const;
export const searchDocTypeSchema = z.enum(searchDocTypeValues);
