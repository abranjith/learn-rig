import { useEffect, useRef, useState } from "react";
import { Progress } from "../components/progress.tsx";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";

// All values arrive already derived from the ledger; these patterns only present them. Game
// colors are marks (icons, bar segments); the numbers and labels are text in `fg`/`fg-muted`.

// ---------------------------------------------------------------------------------------------
// XpCounter

export interface XpCounterLabels {
  readonly total: (formatted: string) => string;
  readonly gained: (formatted: string) => string;
}

export const DEFAULT_XP_LABELS: XpCounterLabels = {
  total: (formatted) => `${formatted} XP`,
  gained: (formatted) => `+${formatted} XP`,
};

export interface XpCounterProps {
  readonly value: number;
  /** XP just earned; a positive delta pops and is announced. */
  readonly delta?: number | undefined;
  readonly locale?: string;
  readonly labels?: Partial<XpCounterLabels>;
}

/** The learner's XP total, with a "+N" pop when XP is earned. */
export function XpCounter({ value, delta, locale, labels }: XpCounterProps) {
  const text = { ...DEFAULT_XP_LABELS, ...labels };
  const format = new Intl.NumberFormat(locale);
  const gained = delta !== undefined && delta > 0 ? format.format(delta) : undefined;
  return (
    <span className="inline-flex items-center gap-1.5 text-fg" data-pattern="xp-counter">
      <Icon name="xp" size="sm" className="text-xp" />
      <span className="font-semibold tabular-nums">{text.total(format.format(value))}</span>
      {gained === undefined ? null : (
        <span
          key={value}
          aria-hidden="true"
          data-part="delta"
          className="inline-block animate-pop text-sm font-semibold text-fg-muted"
        >
          +{gained}
        </span>
      )}
      <span className="sr-only" aria-live="polite">
        {gained === undefined ? "" : text.gained(gained)}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// StreakBadge

export interface StreakBadgeLabels {
  readonly days: (days: number) => string;
  readonly freezes: (held: number) => string;
  readonly atRisk: string;
}

export const DEFAULT_STREAK_LABELS: StreakBadgeLabels = {
  days: (days) => (days === 1 ? "1-day streak" : `${days}-day streak`),
  freezes: (held) =>
    held === 0
      ? "You have no streak savers yet"
      : held === 1
        ? "1 streak saver"
        : `${held} streak savers`,
  atRisk: "Streak at risk today",
};

export interface StreakBadgeProps {
  readonly days: number;
  readonly freezes: number;
  readonly maxFreezes?: number;
  readonly atRisk?: boolean;
  readonly labels?: Partial<StreakBadgeLabels>;
}

/** The current streak, the freeze slots (held and empty) and an at-risk warning. */
export function StreakBadge({
  days,
  freezes,
  maxFreezes = 2,
  atRisk = false,
  labels,
}: StreakBadgeProps) {
  const text = { ...DEFAULT_STREAK_LABELS, ...labels };
  const slots = Math.max(0, Math.floor(maxFreezes));
  const held = Math.min(Math.max(0, freezes), slots);
  return (
    <span
      className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg"
      data-pattern="streak-badge"
      data-at-risk={atRisk ? "true" : undefined}
    >
      <span className="inline-flex items-center gap-1.5 font-semibold">
        <Icon name="streak" size="sm" className="text-streak" />
        {text.days(days)}
      </span>
      <span className="inline-flex items-center gap-1 text-fg-muted">
        <span aria-hidden="true" className="inline-flex gap-0.5">
          {Array.from({ length: slots }, (_, slot) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: slots are positional and fixed
              key={slot}
              data-slot={slot < held ? "held" : "empty"}
              className={cn(slot < held ? "text-freeze" : "text-fg-muted opacity-50")}
            >
              <Icon name="freeze" size="sm" />
            </span>
          ))}
        </span>
        {text.freezes(held)}
      </span>
      {atRisk ? (
        <span className="inline-flex items-center gap-1 font-medium">
          <Icon name="warning" size="sm" className="text-warning" />
          {text.atRisk}
        </span>
      ) : null}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// QuestList

export interface Quest {
  readonly id: string;
  readonly title: string;
  readonly progress: number;
  readonly target: number;
  readonly done: boolean;
  readonly xp: number;
}

export interface QuestListLabels {
  readonly heading: string;
  readonly done: string;
  readonly reward: (xp: number) => string;
  readonly empty: string;
}

export const DEFAULT_QUEST_LABELS: QuestListLabels = {
  heading: "Today's goals",
  done: "Done",
  reward: (xp) => `+${xp} XP`,
  empty: "No goals right now.",
};

export interface QuestListProps {
  readonly quests: readonly Quest[];
  readonly labels?: Partial<QuestListLabels>;
}

/** Today's quests, each with a progress bar, its done state and its XP reward. */
export function QuestList({ quests, labels }: QuestListProps) {
  const previous = useRef(quests);
  const [pulses, setPulses] = useState<string[]>([]);
  useEffect(() => {
    const completed = quests.filter(
      (q) => q.done && previous.current.some((old) => old.id === q.id && !old.done),
    );
    previous.current = quests;
    if (completed.length) setPulses(completed.map((q) => q.id));
  }, [quests]);
  const text = { ...DEFAULT_QUEST_LABELS, ...labels };
  return (
    <section className="flex flex-col gap-3 text-fg" data-pattern="quest-list">
      <h3 className="flex items-center gap-2 font-semibold">
        <Icon name="quest" size="sm" className="text-accent" />
        {text.heading}
      </h3>
      {quests.length === 0 ? <p className="text-sm text-fg-muted">{text.empty}</p> : null}
      <ul className="flex flex-col gap-3">
        {quests.map((quest) => {
          const target = Math.max(1, quest.target);
          const progress = Math.min(Math.max(0, quest.progress), target);
          return (
            <li
              key={quest.id}
              className={cn(
                "flex flex-col gap-1.5",
                quest.done && pulses.includes(quest.id) && "animate-pulse-once",
              )}
              onAnimationEnd={() => setPulses((ids) => ids.filter((id) => id !== quest.id))}
              data-quest={quest.id}
              data-done={quest.done ? "true" : undefined}
            >
              <span className="flex items-center justify-between gap-2 text-sm">
                <span className={cn("font-medium", quest.done && "text-fg-muted line-through")}>
                  {quest.title}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-fg-muted">
                  {quest.done ? (
                    <>
                      <Icon name="check" size="sm" className="text-success" />
                      {text.done}
                    </>
                  ) : (
                    <span className="tabular-nums">
                      {progress}/{target}
                    </span>
                  )}
                  <span aria-hidden="true">·</span>
                  <Icon name="xp" size="sm" className="text-xp" />
                  <span data-part="reward">{text.reward(quest.xp)}</span>
                </span>
              </span>
              <Progress
                value={quest.done ? target : progress}
                max={target}
                aria-label={quest.title}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// ComboMeter

export interface ComboMeterLabels {
  readonly combo: string;
  readonly hits: (hits: number) => string;
}

export const DEFAULT_COMBO_LABELS: ComboMeterLabels = {
  combo: "Combo",
  hits: (hits) => (hits === 1 ? "1 in a row" : `${hits} in a row`),
};

/** Clamps a combo multiplier to a whole number in `1..max`. */
export function clampMultiplier(multiplier: number, max: number): number {
  const ceiling = Math.max(1, Math.floor(max));
  if (!Number.isFinite(multiplier)) {
    return multiplier > 0 ? ceiling : 1;
  }
  return Math.min(ceiling, Math.max(1, Math.floor(multiplier)));
}

export interface ComboMeterProps {
  readonly multiplier: number;
  readonly max?: number;
  readonly hits: number;
  readonly labels?: Partial<ComboMeterLabels>;
}

/** "×2" plus a segmented bar; pulses once when the multiplier rises. */
export function ComboMeter({ multiplier, max = 3, hits, labels }: ComboMeterProps) {
  const text = { ...DEFAULT_COMBO_LABELS, ...labels };
  const ceiling = Math.max(1, Math.floor(max));
  const value = clampMultiplier(multiplier, ceiling);
  const previous = useRef(value);
  const [pulse, setPulse] = useState(0);
  useEffect(() => {
    if (value > previous.current) {
      setPulse((count) => count + 1);
    }
    previous.current = value;
  }, [value]);
  return (
    <span
      className="inline-flex items-center gap-2 text-sm text-fg"
      data-pattern="combo-meter"
      data-multiplier={value}
    >
      <Icon name="combo" size="sm" className="text-combo" />
      <span className="sr-only">{text.combo}</span>
      <span
        key={pulse}
        data-part="multiplier"
        className={cn("inline-block font-semibold tabular-nums", pulse > 0 && "animate-pulse-once")}
      >
        ×{value}
      </span>
      <span aria-hidden="true" className="inline-flex gap-0.5">
        {Array.from({ length: ceiling }, (_, segment) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional and fixed
            key={segment}
            data-filled={segment < value ? "true" : "false"}
            className={cn("h-2 w-4 rounded-sm", segment < value ? "bg-combo" : "bg-border")}
          />
        ))}
      </span>
      <span className="text-fg-muted">{text.hits(hits)}</span>
    </span>
  );
}
