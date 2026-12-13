import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import { COLOR_TOKEN_NAMES } from "../tokens/registry.ts";

/** Animations defined in styles.css (`animate-*`), all running on the motion tokens. */
export const ANIMATIONS = ["fade-in", "pop", "pulse-once", "sheen", "spin-token"] as const;

const twMerge = extendTailwindMerge<"motion">({
  extend: {
    theme: {
      color: [...COLOR_TOKEN_NAMES],
      animate: [...ANIMATIONS],
      ease: ["standard", "emphasized"],
      container: ["measure"],
    },
    classGroups: {
      motion: [{ motion: ["fast", "base", "slow"] }],
    },
    conflictingClassGroups: {
      // motion-* sets both the duration and the timing function.
      motion: ["duration", "ease"],
    },
  },
});

/**
 * Joins class names (clsx) and resolves Tailwind conflicts, last one wins (tailwind-merge),
 * aware of the learn-rig tokens: `cn("text-fg", "text-fg-muted")` → `text-fg-muted`, while
 * `cn("text-sm", "text-fg")` keeps both.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
