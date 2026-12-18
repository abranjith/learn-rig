import { Badge } from "../components/badge.tsx";
import { Progress } from "../components/progress.tsx";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

// Structural copies of the Arena's graded rubric (FEAT-012), so the UI package needs no contract
// dependency. Pass and fail are carried by words and icons; color only reinforces them.

export interface RubricEvidence {
  readonly quote: string;
  /** The template section the quote is from (its id). */
  readonly section?: string | undefined;
  /** The follow-up answer the quote is from (its question number). */
  readonly followUp?: number | undefined;
}

export interface RubricProperty {
  readonly id: string;
  /** `null` while a missed property's wording is hidden (until the attempt is final). */
  readonly text: string | null;
  readonly points: number;
  readonly met: boolean;
  /** Met in round 1 and not judged again in round 2. */
  readonly carried?: boolean | undefined;
  readonly evidence?: readonly RubricEvidence[] | undefined;
}

export interface RubricDimension {
  readonly id: string;
  readonly label: string;
  readonly score: number;
  readonly maxScore: number;
  readonly properties: readonly RubricProperty[];
}

export interface RubricScoreLabels {
  readonly points: (score: number, maxScore: number) => string;
  readonly passMark: (points: number) => string;
  readonly passed: string;
  readonly notPassed: string;
  readonly met: string;
  readonly missed: string;
  readonly pointsWorth: (points: number) => string;
  readonly hidden: string;
  readonly carried: string;
  readonly followUp: (n: number) => string;
  readonly dimensionScore: (label: string) => string;
}

export const DEFAULT_RUBRIC_LABELS: RubricScoreLabels = {
  points: (score, maxScore) => `${score} / ${maxScore} points`,
  passMark: (points) => `pass mark ${points}`,
  passed: "Passed",
  notPassed: "Not passed",
  met: "Met",
  missed: "Missed",
  pointsWorth: (points) => (points === 1 ? "1 point" : `${points} points`),
  hidden: "A property you missed (shown when the attempt is complete)",
  carried: "from round 1",
  followUp: (n) => `Follow-up ${n}`,
  dimensionScore: (label) => `${label} score`,
};

export interface RubricScoreProps {
  readonly dimensions: readonly RubricDimension[];
  readonly score: number;
  readonly maxScore: number;
  readonly passPoints: number;
  readonly passed: boolean;
  /** Section labels by section id, for evidence quotes. */
  readonly sectionLabels?: Readonly<Record<string, string>> | undefined;
  readonly labels?: Partial<RubricScoreLabels> | undefined;
  readonly className?: string;
}

/** A graded rubric: the total against the pass mark, then each dimension and its properties. */
export function RubricScore({
  dimensions,
  score,
  maxScore,
  passPoints,
  passed,
  sectionLabels,
  labels,
  className,
}: RubricScoreProps) {
  const l = { ...DEFAULT_RUBRIC_LABELS, ...labels };
  return (
    <section
      className={cn("flex flex-col gap-4", className)}
      data-pattern="rubric-score"
      data-passed={passed}
    >
      <header className="flex flex-wrap items-center gap-3">
        <p className="text-base font-semibold text-fg">
          {l.points(score, maxScore)} · {l.passMark(passPoints)}
        </p>
        <Badge tone={passed ? "success" : "warning"} data-result={passed ? "passed" : "not-passed"}>
          <Icon name={passed ? "success" : "warning"} size="sm" />
          {passed ? l.passed : l.notPassed}
        </Badge>
      </header>
      <ul className="flex flex-col gap-4">
        {dimensions.map((dimension) => (
          <li key={dimension.id} className="flex flex-col gap-2" data-dimension={dimension.id}>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-fg">{dimension.label}</span>
              <span className="text-fg-muted tabular-nums">
                {dimension.score} / {dimension.maxScore}
              </span>
            </div>
            <Progress
              value={dimension.score}
              max={dimension.maxScore}
              aria-label={l.dimensionScore(dimension.label)}
            />
            <ul className="flex flex-col gap-2">
              {dimension.properties.map((property) => (
                <PropertyRow
                  key={property.id}
                  property={property}
                  labels={l}
                  sectionLabels={sectionLabels}
                />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PropertyRow({
  property,
  labels: l,
  sectionLabels,
}: {
  property: RubricProperty;
  labels: RubricScoreLabels;
  sectionLabels: Readonly<Record<string, string>> | undefined;
}) {
  const evidence = property.evidence ?? [];
  return (
    <li
      className="flex flex-col gap-1.5 rounded-md border border-border bg-surface px-3 py-2"
      data-property={property.id}
      data-met={property.met}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
        <span
          className={cn(
            "inline-flex items-center gap-1 font-medium",
            property.met ? "text-fg" : "text-fg-muted",
          )}
        >
          <Icon name={property.met ? "check" : "close"} size="sm" />
          {property.met ? l.met : l.missed}
        </span>
        <span className="text-fg-muted">· {l.pointsWorth(property.points)}</span>
        {property.carried ? <span className="text-fg-muted">· {l.carried}</span> : null}
      </div>
      <p className={cn("text-sm", property.text === null ? "text-fg-muted italic" : "text-fg")}>
        {property.text ?? l.hidden}
      </p>
      {evidence.map((item, index) => {
        const source =
          item.followUp !== undefined
            ? l.followUp(item.followUp)
            : item.section !== undefined
              ? (sectionLabels?.[item.section] ?? item.section)
              : undefined;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: quotes have no id and never reorder.
          <figure key={index} className="flex flex-col gap-0.5">
            <blockquote className="border-l-2 border-border pl-3 text-sm text-fg-muted">
              {item.quote}
            </blockquote>
            {source === undefined ? null : (
              <figcaption className="pl-3 text-xs text-fg-muted">{source}</figcaption>
            )}
          </figure>
        );
      })}
    </li>
  );
}
