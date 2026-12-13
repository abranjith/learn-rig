import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { Button } from "../components/button.tsx";
import { ToggleGroup, ToggleGroupItem } from "../components/toggle-group.tsx";
import { Icon } from "../icons/icon.tsx";
import { useControllable } from "../lib/use-controllable.ts";

export interface Beat {
  readonly id: string;
  /** The beat's content, already rendered. */
  readonly content: ReactNode;
  /** Citation markers for the beat (FEAT-009 passes CitationMarker elements). */
  readonly citations?: ReactNode;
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
  beatOf: (current, total) => `Beat ${current} of ${total}`,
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
  readonly onModeChange: (mode: BeatMode) => void;
  readonly index?: number;
  readonly defaultIndex?: number;
  readonly onIndexChange?: (index: number) => void;
  /** The learner reached the end: hand off to the follow-up questions. */
  readonly onComplete: () => void;
  readonly labels?: Partial<BeatStepperLabels>;
}

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), Math.max(max, 0));

function isTextEntry(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/**
 * Shows a layer's beats one at a time (step mode, the default) or all at once (scroll mode).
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
      onComplete();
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
        variant="outline"
        size="sm"
      >
        <ToggleGroupItem value="step">{text.step}</ToggleGroupItem>
        <ToggleGroupItem value="scroll">{text.scroll}</ToggleGroupItem>
      </ToggleGroup>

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
            <div key={beat.id} className="flex flex-col gap-2 animate-fade-in" data-beat={beat.id}>
              {beat.content}
              {beat.citations === undefined ? null : <div>{beat.citations}</div>}
            </div>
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
        <div className="flex flex-col gap-6">
          {beats.map((item, position) => (
            <section
              key={item.id}
              aria-label={text.beatOf(position + 1, beats.length)}
              className="flex flex-col gap-2"
              data-beat={item.id}
            >
              {item.content}
              {item.citations === undefined ? null : <div>{item.citations}</div>}
            </section>
          ))}
          <Button className="self-end" onClick={onComplete}>
            {text.continue}
            <Icon name="chevron-right" size="sm" />
          </Button>
        </div>
      )}
    </div>
  );
}
