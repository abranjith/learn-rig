import type { ScenarioPayload } from "../kinds/practice-kinds.js";
import type { GradedDimension, GradeEvidence } from "../schemas/grade.js";

/** The grader's verdict on one property. */
export interface PropertyVerdict {
  readonly met: boolean;
  readonly evidence: readonly GradeEvidence[];
  /** Met in round 1 and not judged again. */
  readonly carried?: boolean;
}

export interface ScoredGrade {
  readonly dimensions: GradedDimension[];
  readonly score: number;
  readonly maxScore: number;
  readonly passPoints: number;
  readonly passed: boolean;
}

/**
 * Scores a grade from per-property verdicts and the scenario's rubric (FEAT-012 D3): a
 * dimension earns the points of its met properties; the scenario passes at `passPoints`. A
 * property without a verdict counts as missed. Pure.
 */
export function scoreGrade(
  rubric: ScenarioPayload["rubric"],
  verdicts: ReadonlyMap<string, PropertyVerdict>,
): ScoredGrade {
  let score = 0;
  let maxScore = 0;
  const dimensions: GradedDimension[] = rubric.dimensions.map((dimension) => {
    const properties = dimension.properties.map((property) => {
      const verdict = verdicts.get(property.id);
      return {
        id: property.id,
        text: property.text,
        points: property.points,
        met: verdict?.met === true,
        carried: verdict?.carried === true,
        evidence: [...(verdict?.evidence ?? [])],
      };
    });
    const dimensionScore = properties
      .filter((property) => property.met)
      .reduce((sum, property) => sum + property.points, 0);
    const dimensionMax = properties.reduce((sum, property) => sum + property.points, 0);
    score += dimensionScore;
    maxScore += dimensionMax;
    return {
      id: dimension.id,
      label: dimension.label,
      score: dimensionScore,
      maxScore: dimensionMax,
      properties,
    };
  });
  return {
    dimensions,
    score,
    maxScore,
    passPoints: rubric.passPoints,
    passed: score >= rubric.passPoints,
  };
}

/** Every property id of a rubric, in order. */
export function rubricPropertyIds(rubric: ScenarioPayload["rubric"]): string[] {
  return rubric.dimensions.flatMap((dimension) => dimension.properties.map(({ id }) => id));
}
