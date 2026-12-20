import { type ReactNode, useId, useState } from "react";
import { Button } from "../components/button.tsx";
import { Label } from "../components/label.tsx";
import { Textarea } from "../components/textarea.tsx";
import { Icon } from "../icons/icon.tsx";
import { useControllable } from "../lib/use-controllable.ts";

export interface HunchPromptLabels {
  readonly title: string;
  readonly guess: string;
  readonly reveal: string;
  readonly yourHunch: string;
  readonly whatHappens: string;
}

export const DEFAULT_HUNCH_LABELS: HunchPromptLabels = {
  title: "Quick guess",
  guess: "Just for you, never graded",
  reveal: "Show the answer",
  yourHunch: "Your guess",
  whatHappens: "What happens",
};

export interface HunchPromptProps {
  /** The prediction question, already rendered. */
  readonly prompt: ReactNode;
  /** The answer shown after reveal, already rendered. */
  readonly reveal: ReactNode;
  readonly revealed?: boolean;
  readonly defaultRevealed?: boolean;
  readonly onRevealedChange?: (revealed: boolean) => void;
  /** Called with the learner's guess when they reveal (empty string when none). */
  readonly onGuess?: (guess: string) => void;
  readonly labels?: Partial<HunchPromptLabels>;
}

/**
 * Opens every layer: a quick prediction before reading. Wrong guesses are expected; there is
 * no score and no XP here.
 */
export function HunchPrompt({
  prompt,
  reveal,
  revealed,
  defaultRevealed = false,
  onRevealedChange,
  onGuess,
  labels,
}: HunchPromptProps) {
  const text = { ...DEFAULT_HUNCH_LABELS, ...labels };
  const [isRevealed, setRevealed] = useControllable(revealed, defaultRevealed, onRevealedChange);
  const [guess, setGuess] = useState("");
  const guessId = useId();
  const titleId = useId();

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-xl bg-hl-yellow-soft p-6 text-fg"
      data-pattern="hunch-prompt"
    >
      <h3 id={titleId} className="flex items-center gap-2 text-sm font-bold text-hl-yellow-ink">
        <Icon name="hunch" size="sm" />
        {text.title}
      </h3>
      <div className="font-display text-[22px] leading-snug font-semibold text-balance">
        {prompt}
      </div>
      {isRevealed ? (
        <div aria-live="polite" className="grid gap-3 animate-pop sm:grid-cols-2">
          <div className="flex flex-col gap-1 rounded-lg bg-surface p-4">
            <span className="text-sm font-medium text-fg-muted">{text.yourHunch}</span>
            <p className="whitespace-pre-wrap">{guess.trim() === "" ? "—" : guess}</p>
          </div>
          <div className="flex flex-col gap-1 rounded-lg bg-surface p-4">
            <span className="text-sm font-medium text-fg-muted">{text.whatHappens}</span>
            <div>{reveal}</div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Label htmlFor={guessId} className="text-fg-muted">
            {text.guess}
          </Label>
          <Textarea
            id={guessId}
            value={guess}
            onChange={(event) => setGuess(event.target.value)}
            rows={2}
            className="bg-surface"
          />
          <Button
            className="self-start"
            onClick={() => {
              onGuess?.(guess);
              setRevealed(true);
            }}
          >
            {text.reveal}
          </Button>
        </div>
      )}
    </section>
  );
}
