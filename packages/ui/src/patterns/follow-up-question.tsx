import { type ReactNode, useId, useState } from "react";
import { Button } from "../components/button.tsx";
import { Checkbox } from "../components/checkbox.tsx";
import { Label } from "../components/label.tsx";
import { RadioGroup, RadioGroupItem } from "../components/radio-group.tsx";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

export interface FollowUpOption {
  readonly id: string;
  /** The option text, already rendered. */
  readonly content: ReactNode;
}

export type FollowUpStatus = "unanswered" | "correct" | "incorrect" | "flagged";

export interface FollowUpQuestionLabels {
  readonly submit: string;
  readonly correct: string;
  readonly incorrect: string;
  readonly yourAnswer: string;
  readonly correctAnswer: string;
  readonly xp: (amount: number) => string;
  readonly practice: string;
  readonly flagged: string;
  readonly reportIssue: string;
}

export const DEFAULT_FOLLOW_UP_LABELS: FollowUpQuestionLabels = {
  submit: "Check answer",
  correct: "Correct",
  incorrect: "Not quite",
  yourAnswer: "your answer",
  correctAnswer: "correct answer",
  xp: (amount) => `+${amount} XP`,
  practice: "Practice: no XP",
  flagged: "Reported: hidden from review until the layer changes",
  reportIssue: "Report an issue",
};

export interface FollowUpQuestionProps {
  readonly id: string;
  /** The question, already rendered. */
  readonly prompt: ReactNode;
  readonly options: readonly FollowUpOption[];
  /** Several answers may be right (checkboxes) instead of one (radio buttons). */
  readonly multiple: boolean;
  readonly status: FollowUpStatus;
  /** The ids the learner chose, shown after answering. */
  readonly selected?: readonly string[];
  /** The right option ids, marked after answering when given. */
  readonly correctIds?: readonly string[];
  readonly explanation?: ReactNode;
  /** XP the answer earned (first correct answer only). */
  readonly xpAwarded?: number;
  /** The question was answered before (after a reset): no XP. */
  readonly practice?: boolean;
  /** Called with the chosen ids, in option order. Grading happens outside this component. */
  readonly onSubmit: (selectedIds: readonly string[]) => void;
  /** Shows "Report an issue" when given. */
  readonly onReportIssue?: () => void;
  readonly labels?: Partial<FollowUpQuestionLabels>;
}

/**
 * A follow-up (choice) question after a layer. Shows the result it is given; correctness is
 * conveyed by text and icon, never color alone.
 */
export function FollowUpQuestion({
  id,
  prompt,
  options,
  multiple,
  status,
  selected,
  correctIds,
  explanation,
  xpAwarded,
  practice = false,
  onSubmit,
  onReportIssue,
  labels,
}: FollowUpQuestionProps) {
  const text = { ...DEFAULT_FOLLOW_UP_LABELS, ...labels };
  const [choice, setChoice] = useState<readonly string[]>(selected ?? []);
  const promptId = useId();
  const answered = status !== "unanswered";
  const chosen = answered ? (selected ?? choice) : choice;
  const ordered = (ids: readonly string[]) =>
    options.map((option) => option.id).filter((optionId) => ids.includes(optionId));

  const marks = (optionId: string): string[] => {
    if (!answered || status === "flagged") {
      return [];
    }
    const result: string[] = [];
    if (chosen.includes(optionId)) {
      result.push(text.yourAnswer);
    }
    if (correctIds?.includes(optionId)) {
      result.push(text.correctAnswer);
    }
    return result;
  };

  const optionRow = (option: FollowUpOption, control: ReactNode, inputId: string) => {
    const notes = marks(option.id);
    const isRight =
      correctIds?.includes(option.id) ?? (status === "correct" && chosen.includes(option.id));
    const isWrongPick = chosen.includes(option.id) && status === "incorrect" && !isRight;
    return (
      <div
        key={option.id}
        className={cn(
          "flex items-start gap-3 rounded-md border p-3",
          answered && isRight && notes.length > 0 && "border-success bg-success-subtle",
          answered && isWrongPick && "border-danger bg-danger-subtle",
        )}
        data-option={option.id}
      >
        {control}
        <Label htmlFor={inputId} className="flex-1 font-normal">
          {option.content}
          {notes.length === 0 ? null : (
            <span className="ml-2 inline-flex items-center gap-1 text-sm font-medium">
              <Icon name={isWrongPick ? "danger" : "success"} size="sm" />
              {notes.join(", ")}
            </span>
          )}
        </Label>
      </div>
    );
  };

  return (
    <section
      aria-labelledby={promptId}
      className="flex flex-col gap-3 rounded-lg border bg-surface p-4 text-fg"
      data-pattern="follow-up-question"
      data-question={id}
      data-status={status}
    >
      <div id={promptId} className="flex items-start gap-2 font-medium">
        <Icon name="question" size="sm" className="mt-1" />
        <div>{prompt}</div>
      </div>

      {multiple ? (
        <fieldset className="flex flex-col gap-2" aria-labelledby={promptId} disabled={answered}>
          {options.map((option) => {
            const inputId = `${promptId}-${option.id}`;
            return optionRow(
              option,
              <Checkbox
                id={inputId}
                className="mt-1"
                checked={chosen.includes(option.id)}
                disabled={answered}
                onCheckedChange={(checked) =>
                  setChoice((current) =>
                    checked === true
                      ? ordered([...current, option.id])
                      : current.filter((value) => value !== option.id),
                  )
                }
              />,
              inputId,
            );
          })}
        </fieldset>
      ) : (
        <RadioGroup
          aria-labelledby={promptId}
          value={chosen[0] ?? ""}
          disabled={answered}
          onValueChange={(value) => setChoice([value])}
          className="flex flex-col gap-2"
        >
          {options.map((option) => {
            const inputId = `${promptId}-${option.id}`;
            return optionRow(
              option,
              <RadioGroupItem id={inputId} value={option.id} className="mt-1" />,
              inputId,
            );
          })}
        </RadioGroup>
      )}

      <div role="status" className="flex flex-col gap-2">
        {status === "correct" || status === "incorrect" ? (
          <p className="flex flex-wrap items-center gap-2 font-medium">
            <Icon
              name={status === "correct" ? "success" : "danger"}
              className={status === "correct" ? "text-success" : "text-danger"}
            />
            {status === "correct" ? text.correct : text.incorrect}
            {status === "correct" && xpAwarded !== undefined && xpAwarded > 0 && !practice ? (
              <span className="inline-flex items-center gap-1">
                <Icon name="xp" size="sm" className="text-xp" />
                {text.xp(xpAwarded)}
              </span>
            ) : null}
            {practice ? <span className="text-sm text-fg-muted">{text.practice}</span> : null}
          </p>
        ) : null}
        {status === "flagged" ? (
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <Icon name="flag" size="sm" />
            {text.flagged}
          </p>
        ) : null}
        {answered && status !== "flagged" && explanation !== undefined ? (
          <div className="text-fg-muted">{explanation}</div>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2">
        {answered ? (
          <span />
        ) : (
          <Button disabled={choice.length === 0} onClick={() => onSubmit(ordered(choice))}>
            {text.submit}
          </Button>
        )}
        {onReportIssue === undefined ? null : (
          <Button variant="ghost" size="sm" onClick={onReportIssue}>
            <Icon name="flag" size="sm" />
            {text.reportIssue}
          </Button>
        )}
      </div>
    </section>
  );
}
