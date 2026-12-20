import type { ReactNode } from "react";
import { Icon } from "../icons/icon.tsx";
import { cn } from "../lib/cn.ts";
import type { CollectionTier, MasteryState } from "../tokens/registry.ts";

// Game and mastery colors are marks only (dot, ring, stripe, icon). Every state also has a text
// label in `fg` or `fg-muted`, so color is never the only signal.

// ---------------------------------------------------------------------------------------------
// MasteryBadge

export const DEFAULT_MASTERY_LABELS: Readonly<Record<MasteryState, string>> = {
  unseen: "New",
  studied: "Read",
  checked: "Answered",
  retained: "Remembered",
  applied: "Mastered",
};

const MASTERY_DOT: Readonly<Record<MasteryState, string>> = {
  unseen: "bg-mastery-unseen",
  studied: "bg-mastery-studied",
  checked: "bg-mastery-checked",
  retained: "bg-mastery-retained",
  applied: "bg-mastery-applied",
};

export interface MasteryBadgeProps {
  readonly state: MasteryState;
  readonly labels?: Partial<Record<MasteryState, string>> | undefined;
  readonly className?: string;
}

/** A dot in the state's mastery color plus the state's label. */
export function MasteryBadge({ state, labels, className }: MasteryBadgeProps) {
  const label = labels?.[state] ?? DEFAULT_MASTERY_LABELS[state];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 text-sm text-fg", className)}
      data-pattern="mastery-badge"
      data-state={state}
    >
      <span aria-hidden="true" className={cn("size-2.5 rounded-full", MASTERY_DOT[state])} />
      {label}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// CodexCard

export type CodexTier = "none" | CollectionTier;

export interface CodexCardLabels {
  readonly tiers: Readonly<Record<CodexTier, string>>;
  readonly undiscovered: string;
  readonly upgraded: string;
  readonly mastery: Readonly<Record<MasteryState, string>>;
}

export const DEFAULT_CODEX_LABELS: CodexCardLabels = {
  tiers: { none: "No tier", bronze: "Bronze", silver: "Silver", gold: "Gold", foil: "Foil" },
  undiscovered: "Hidden topic",
  upgraded: "New tier",
  mastery: DEFAULT_MASTERY_LABELS,
};

const TIER_RING: Readonly<Record<CodexTier, string>> = {
  none: "border-border",
  bronze: "border-tier-bronze",
  silver: "border-tier-silver",
  gold: "border-tier-gold",
  foil: "border-tier-foil",
};

const TIER_MARK: Readonly<Record<CodexTier, string>> = {
  none: "text-fg-muted",
  bronze: "text-tier-bronze",
  silver: "text-tier-silver",
  gold: "text-tier-gold",
  foil: "text-tier-foil",
};

export interface CodexCardProps {
  readonly title: ReactNode;
  readonly summary?: ReactNode;
  readonly tier: CodexTier;
  readonly mastery: MasteryState;
  /** `false` is fog of war: the card is dimmed and its content is not rendered at all. */
  readonly revealed: boolean;
  readonly upgraded?: boolean;
  /** Makes the whole card a button. */
  readonly onOpen?: () => void;
  readonly labels?: {
    readonly tiers?: Partial<Record<CodexTier, string>>;
    readonly undiscovered?: string;
    readonly upgraded?: string;
    readonly mastery?: Partial<Record<MasteryState, string>>;
  };
  readonly className?: string;
}

/** A collectible concept card with a tier ring, a tier label and the concept's mastery. */
export function CodexCard({
  title,
  summary,
  tier,
  mastery,
  revealed,
  upgraded,
  onOpen,
  labels,
  className,
}: CodexCardProps) {
  const tierLabel = labels?.tiers?.[tier] ?? DEFAULT_CODEX_LABELS.tiers[tier];
  const undiscovered = labels?.undiscovered ?? DEFAULT_CODEX_LABELS.undiscovered;
  const rootClass = cn(
    "relative flex w-full flex-col gap-2 overflow-hidden rounded-xl border-2 bg-surface p-4 text-left text-fg shadow-sm",
    revealed && upgraded && "animate-pulse-once",
    revealed ? TIER_RING[tier] : "border-dashed border-border bg-surface-sunken",
    onOpen === undefined
      ? null
      : "cursor-pointer motion-fast hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
    className,
  );
  const content = revealed ? (
    <>
      {tier === "foil" ? (
        <span
          aria-hidden="true"
          data-part="sheen"
          className="absolute inset-x-0 top-0 h-1.5 animate-sheen bg-linear-to-r from-tier-foil via-tier-foil-2 to-tier-foil bg-size-[200%_100%]"
        />
      ) : null}
      <span className="flex items-center justify-between gap-2">
        <span className="font-semibold">{title}</span>
        <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
          <Icon name="card" size="sm" className={TIER_MARK[tier]} />
          {tierLabel}
        </span>
      </span>
      {summary === undefined ? null : <span className="text-sm text-fg-muted">{summary}</span>}
      {upgraded && (
        <span className="text-sm text-fg-muted">
          {labels?.upgraded ?? DEFAULT_CODEX_LABELS.upgraded}
        </span>
      )}
      <MasteryBadge state={mastery} labels={labels?.mastery} />
    </>
  ) : (
    <span className="flex items-center gap-2 text-fg-muted">
      <Icon name="locked" size="sm" />
      <span>{undiscovered}</span>
      <span>Explore to reveal</span>
    </span>
  );
  const data = {
    "data-pattern": "codex-card",
    "data-tier": revealed ? tier : undefined,
    "data-revealed": revealed ? "true" : "false",
  };
  return onOpen === undefined ? (
    <div className={rootClass} {...data}>
      {content}
    </div>
  ) : (
    <button type="button" className={rootClass} onClick={onOpen} {...data}>
      {content}
    </button>
  );
}
