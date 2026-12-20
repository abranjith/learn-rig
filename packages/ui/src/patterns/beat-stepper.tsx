import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { Button } from "../components/button.tsx";
import { ToggleGroup, ToggleGroupItem } from "../components/toggle-group.tsx";
import { Icon } from "../icons/icon.tsx";
import { useControllable } from "../lib/use-controllable.ts";

export interface Beat {
  readonly id: string;
  /** The beat's content, already rendered. */
  readonly content: ReactNode;
  /** Quiet per-step actions shown at the card's end (source and report icon buttons). */
  readonly actions?: ReactNode;
}

export type BeatMode = "step" | "scroll";

export interface BeatStepperLabels {
  readonly beatOf: (current: number, total: number) => string;
  readonly back: string;
  readonly next: string;
  readonly finish: string;
  readonly continue: string;
  readonly mode: string;
  readonly step: string;
  readonly scroll: string;
}

export const DEFAULT_BEAT_STEPPER_LABELS: BeatStepperLabels = {
  beatOf: (current, total) => `Step ${current} of ${total}`,
  back: "Back",
  next: "Next",
  finish: "Continue to questions",
  continue: "Continue to questions",
  mode: "Reading mode",
  step: "Step",
  scroll: "Scroll",
};

export interface BeatStepperProps {
  readonly beats: readonly Beat[];
  readonly mode: BeatMode;
  /** Shows the Step/Scroll toggle. Leave out when the mode is a setting chosen elsewhere. */
  readonly onModeChange?: ((mode: BeatMode) => void) | undefined;
  readonly index?: number;
  readonly defaultIndex?: number;
  readonly onIndexChange?: (index: number) => void;
  /**
   * The learner reached the end: hand off to the follow-up questions. In scroll mode the finish
   * button only renders when this is given.
   */
  readonly onComplete?: (() => void) | undefined;
  readonly labels?: Partial<BeatStepperLabels>;
}

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), Math.max(max, 0));

function isTextEntry(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function StepCard({
  number,
  actions,
  children,
  className,
  ...rest
}: {
  number: number;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
  "data-beat"?: string;
}) {
  return (
    <article
      className={`flex flex-col gap-2 rounded-xl bg-surface px-5 pt-5 pb-3 ${className ?? ""}`}
      {...rest}
    >
      <div className="flex items-start gap-4">
        <span
          aria-hidden="true"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-primary font-display font-extrabold text-primary-fg"
        >
          {number}
        </span>
        <div className="min-w-0 flex-1 text-lg leading-relaxed text-pretty">{children}</div>
      </div>
      {actions === undefined ? null : (
        <div className="flex min-h-9 flex-wrap items-center justify-end gap-1">{actions}</div>
      )}
    </article>
  );
}

/**
 * Shows a lesson's steps one at a time (step mode) or all at once (scroll mode), each as a
 * numbered card.
 * Left and Right arrow keys move between beats; moving focuses the new beat's heading so screen
 * readers read it.
 */
export function BeatStepper({
  beats,
  mode,
  onModeChange,
  index,
  defaultIndex = 0,
  onIndexChange,
  onComplete,
  labels,
}: BeatStepperProps) {
  const text = { ...DEFAULT_BEAT_STEPPER_LABELS, ...labels };
  const last = beats.length - 1;
  const [rawCurrent, setCurrent] = useControllable(index, defaultIndex, onIndexChange);
  const current = clamp(rawCurrent, last);
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `current` is the trigger: focus follows the step
  useEffect(() => {
    if (moved.current && mode === "step") {
      heading.current?.focus();
    }
  }, [current, mode]);

  const go = (next: number) => {
    const target = clamp(next, last);
    if (target !== current) {
      moved.current = true;
      setCurrent(target);
    }
  };
  const advance = () => {
    if (current >= last) {
      onComplete?.();
    } else {
      go(current + 1);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (mode !== "step" || isTextEntry(event.target)) {
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      advance();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(current - 1);
    }
  };

  const beat = beats[current];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow keys are a shortcut; every action also has a button
    <div className="flex flex-col gap-4" data-pattern="beat-stepper" onKeyDown={onKeyDown}>
      {onModeChange && (
        <ToggleGroup
          type="single"
          value={mode}
          onValueChange={(value) => {
            if (value === "step" || value === "scroll") {
              onModeChange(value);
            }
          }}
          aria-label={text.mode}
          className="self-end"
        >
          <ToggleGroupItem value="step">{text.step}</ToggleGroupItem>
          <ToggleGroupItem value="scroll">{text.scroll}</ToggleGroupItem>
        </ToggleGroup>
      )}

      {mode === "step" ? (
        beat === undefined ? null : (
          <section aria-labelledby={headingId} className="flex flex-col gap-3">
            <h3
              id={headingId}
              ref={heading}
              tabIndex={-1}
              className="flex items-center gap-2 text-sm font-medium text-fg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="beat" size="sm" />
              {text.beatOf(current + 1, beats.length)}
            </h3>
            <StepCard
              key={beat.id}
              number={current + 1}
              actions={beat.actions}
              className="animate-fade-in"
              data-beat={beat.id}
            >
              {beat.content}
            </StepCard>
            <div className="flex items-center justify-between gap-2">
              <Button variant="outline" onClick={() => go(current - 1)} disabled={current === 0}>
                <Icon name="chevron-left" size="sm" />
                {text.back}
              </Button>
              <Button onClick={advance}>
                {current >= last ? text.finish : text.next}
                <Icon name="chevron-right" size="sm" />
              </Button>
            </div>
          </section>
        )
      ) : (
        <div className="flex flex-col gap-4">
          {beats.map((item, position) => (
            <StepCard
              key={item.id}
              number={position + 1}
              actions={item.actions}
              aria-label={text.beatOf(position + 1, beats.length)}
              className="lr-reveal"
              data-beat={item.id}
            >
              {item.content}
            </StepCard>
          ))}
          {onComplete && (
            <Button className="self-end" onClick={onComplete}>
              {text.continue}
              <Icon name="chevron-right" size="sm" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
