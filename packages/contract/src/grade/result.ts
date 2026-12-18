import type { ScenarioPayload } from "../kinds/practice-kinds.js";
import type { GradeAgentOutput, GradeResult } from "../schemas/grade.js";
import { openProperties } from "./check.js";
import { type PropertyVerdict, scoreGrade } from "./score.js";

export interface BuildGradeResultInput {
  readonly scenarioId: string;
  readonly contentHash: string;
  readonly scenario: ScenarioPayload;
  readonly round: 1 | 2;
  /** An output that passed `checkGrade`. */
  readonly output: GradeAgentOutput;
  /** Round 2: the round-1 grade, whose met properties carry over. */
  readonly round1?: GradeResult;
  readonly grader: GradeResult["grader"];
}

/**
 * Builds the stored grade from a checked agent output (FEAT-012 D3): property texts and labels
 * come from the scenario, scores from `scoreGrade`; in round 2 the round-1 met properties are
 * carried over and only the open ones take the new verdicts. Pure.
 */
export function buildGradeResult(input: BuildGradeResultInput): GradeResult {
  const { scenario, round, output, round1 } = input;
  const verdicts = new Map<string, PropertyVerdict>();
  if (round === 2 && round1 !== undefined) {
    for (const property of round1.dimensions.flatMap((d) => d.properties)) {
      if (property.met) {
        verdicts.set(property.id, { met: true, evidence: property.evidence, carried: true });
      }
    }
  }
  const open = new Set(openProperties(scenario, round, round1));
  for (const property of output.properties) {
    if (open.has(property.id) && !verdicts.has(property.id)) {
      verdicts.set(property.id, { met: property.met, evidence: property.evidence });
    }
  }
  const scored = scoreGrade(scenario.rubric, verdicts);
  return {
    version: 1,
    scenario: { id: input.scenarioId, contentHash: input.contentHash },
    round,
    dimensions: scored.dimensions,
    score: scored.score,
    maxScore: scored.maxScore,
    passPoints: scored.passPoints,
    passed: scored.passed,
    summary: output.summary.trim(),
    gaps: output.gaps.map((gap) => ({ ...gap })),
    followUps:
      round === 1
        ? output.followUps.map((followUp, index) => ({
            n: index + 1,
            question: followUp.question,
            ...(followUp.section === undefined ? {} : { section: followUp.section }),
            properties: [...followUp.properties],
          }))
        : [],
    grader: input.grader,
  };
}
