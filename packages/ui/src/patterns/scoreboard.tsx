import { cn } from "../lib/cn.ts";

export interface ScoreboardItem {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  /** Marks a round that beat the best: a mint tile that pulses once. */
  readonly emphasis?: "new-best" | undefined;
}

export interface ScoreboardProps {
  /** The board's accessible name, e.g. "Scores". */
  readonly label: string;
  readonly items: readonly ScoreboardItem[];
  readonly className?: string | undefined;
}

/**
 * Scores side by side as a description list: Your best, Last time and This round. A new best
 * gets a mint tile and a single pulse, which calm mode and reduced motion stop.
 */
export function Scoreboard({ label, items, className }: ScoreboardProps) {
  return (
    <section aria-label={label} className={cn("@container", className)}>
      <dl className="m-0 grid grid-cols-1 gap-3 @xs:grid-cols-3" data-pattern="scoreboard">
        {items.map(({ id, label: name, value, emphasis }) => (
          <div
            key={id}
            data-score={id}
            data-emphasis={emphasis}
            className={cn(
              "flex flex-col gap-1 rounded-xl border border-border p-3",
              emphasis === "new-best"
                ? "animate-pulse-once border-transparent bg-hl-mint-soft text-fg"
                : "bg-surface",
            )}
          >
            <dt className="text-sm text-fg-muted">{name}</dt>
            <dd className="m-0 font-display text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
