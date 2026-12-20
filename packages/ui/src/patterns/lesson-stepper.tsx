import type { MouseEvent } from "react";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

export interface LessonStepperStage {
  readonly id: string;
  readonly label: string;
  /** The id of the section this stage scrolls to. */
  readonly anchor: string;
}

export interface LessonStepperProps {
  /** The navigation's accessible name, e.g. "Lesson progress". */
  readonly label: string;
  readonly stages: readonly LessonStepperStage[];
  readonly current: string;
  readonly done?: readonly string[];
  /** Called instead of the default jump when a stage is chosen. */
  readonly onSelect?: (id: string) => void;
  readonly doneLabel?: (label: string) => string;
}

const defaultDone = (label: string) => `${label}, done`;

/**
 * Where the learner is in a lesson: Quick guess → Learn → Check yourself → Next topic. The
 * current stage is highlighted, done stages are ink with a check, and each stage links to its
 * section. Connectors are decoration only.
 */
export function LessonStepper({
  label,
  stages,
  current,
  done = [],
  onSelect,
  doneLabel = defaultDone,
}: LessonStepperProps) {
  const select = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    if (!onSelect) return;
    event.preventDefault();
    onSelect(id);
  };
  return (
    <nav aria-label={label} className="@container" data-pattern="lesson-stepper">
      <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0 text-[13px] font-semibold">
        {stages.map((stage, index) => {
          const isCurrent = stage.id === current;
          const isDone = !isCurrent && done.includes(stage.id);
          return (
            <li key={stage.id} className={cn("flex items-center gap-2", index > 0 && "@md:flex-1")}>
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "hidden h-0.5 min-w-4 flex-1 @md:block",
                    isDone || isCurrent ? "bg-fg" : "bg-border-strong",
                  )}
                />
              )}
              <a
                href={`#${stage.anchor}`}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={isDone ? doneLabel(stage.label) : undefined}
                data-state={isCurrent ? "current" : isDone ? "done" : "upcoming"}
                onClick={(event) => select(event, stage.id)}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 py-1.5 whitespace-nowrap no-underline motion-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  isCurrent && "bg-hl-yellow text-on-highlight",
                  isDone && "bg-primary text-primary-fg",
                  !isCurrent && !isDone && "bg-surface text-fg-muted hover:text-fg",
                )}
              >
                {isDone && <Icon name="check" size="sm" />}
                {stage.label}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
