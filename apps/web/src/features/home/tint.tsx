import { AccentScope, type HighlightTone, resolveAccent, useThemeTokens } from "@learn-rig/ui";
import { useCallback } from "react";
import type { CourseTint } from "./models.js";

const SOLID: Record<HighlightTone, string> = {
  yellow: "bg-hl-yellow",
  mint: "bg-hl-mint",
  coral: "bg-hl-coral",
  lilac: "bg-hl-lilac",
  sky: "bg-hl-sky",
};
const SOFT: Record<HighlightTone, string> = {
  yellow: "bg-hl-yellow-soft",
  mint: "bg-hl-mint-soft",
  coral: "bg-hl-coral-soft",
  lilac: "bg-hl-lilac-soft",
  sky: "bg-hl-sky-soft",
};

/** The AccentScope check as a predicate, for `courseTint`. */
export function useAcceptsAccent() {
  const tokens = useThemeTokens();
  return useCallback((accent: string) => resolveAccent(accent, tokens).applied, [tokens]);
}

/** A small dot in the course's tint. */
export function TintDot({ tint }: { tint: CourseTint }) {
  if (tint.kind === "tone")
    return (
      <span aria-hidden="true" className={`inline-block size-3 rounded-full ${SOLID[tint.tone]}`} />
    );
  return (
    <AccentScope accent={tint.accent}>
      <span aria-hidden="true" className="inline-block size-3 rounded-full bg-accent" />
    </AccentScope>
  );
}

/** Class names for a tinted card header. Accents use `accent-subtle` inside an AccentScope. */
export function tintHeader(tint: CourseTint) {
  return tint.kind === "tone" ? SOFT[tint.tone] : "bg-accent-subtle";
}
