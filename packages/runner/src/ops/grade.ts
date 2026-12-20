import { gradeAgentOutputSchema } from "@learn-rig/contract";
import { NO_TOOL_CAPABILITIES, type OpCapabilities } from "./types.js";

/**
 * The read-only `grade` op (FEAT-012 D1). It runs outside the commit pipeline (`runGradeJob`):
 * no git, no rig lock, no writes. So it is not in `OPS` and has no tasks to plan.
 */
export interface GradeOpDefinition {
  readonly name: "grade";
  readonly version: string;
  readonly mode: "agent";
  readonly skill: "grade";
  readonly capabilities: OpCapabilities;
  readonly defaultBudgetUsd: number;
  readonly outputSchema: typeof gradeAgentOutputSchema;
}

export const gradeOp: GradeOpDefinition = {
  name: "grade",
  version: "1.1.0",
  mode: "agent",
  skill: "grade",
  capabilities: NO_TOOL_CAPABILITIES,
  defaultBudgetUsd: 0.5,
  outputSchema: gradeAgentOutputSchema,
};
