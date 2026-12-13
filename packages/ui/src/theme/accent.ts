import { formatHex, interpolate } from "culori";
import { ACCENT_TEXT_COLORS } from "../themes/accent-text.ts";
import { contrastRatio } from "../tokens/contrast.ts";
import { NON_TEXT_CONTRAST, TEXT_CONTRAST } from "../tokens/registry.ts";
import type { ThemeTokens } from "./runtime.ts";

/** How much of the accent the `accent-subtle` tint mixes into the surface. */
export const ACCENT_SUBTLE_MIX = 0.12;

const HEX6 = /^#[0-9a-fA-F]{6}$/;
const SURFACES = ["bg", "surface", "surface-raised", "surface-sunken"] as const;

export type ResolvedAccent =
  | { readonly applied: false; readonly reason?: undefined }
  | {
      readonly applied: false;
      readonly reason: "invalid-color";
    }
  | {
      readonly applied: false;
      readonly reason: "low-contrast";
      /** Every measured pair (`"accent/surface"` → ratio), failing or not. */
      readonly ratios: Readonly<Record<string, number>>;
      /** The pairs below their minimum. */
      readonly failing: readonly string[];
    }
  | {
      readonly applied: true;
      readonly reason?: undefined;
      readonly accent: string;
      readonly accentFg: string;
      readonly accentSubtle: string;
      readonly ratios: Readonly<Record<string, number>>;
    };

const round = (ratio: number) => Math.round(ratio * 100) / 100;

/**
 * Decides whether a rig's accent color can replace the theme accent in this theme (plan §6:
 * "validated as a color value and checked for contrast before use"). Pure.
 *
 * The accent must work as link text on every surface (4.5:1), its text color (black or white,
 * whichever contrasts more) must be readable on it (4.5:1), and body text must stay readable on
 * its tint. A rig accent may therefore apply in one theme and not in another.
 */
export function resolveAccent(accent: string | undefined, tokens: ThemeTokens): ResolvedAccent {
  if (accent === undefined) {
    return { applied: false };
  }
  if (!HEX6.test(accent)) {
    return { applied: false, reason: "invalid-color" };
  }
  const value = accent.toLowerCase();
  const colors = tokens.colors;
  const onDark = contrastRatio(ACCENT_TEXT_COLORS.dark, value);
  const onLight = contrastRatio(ACCENT_TEXT_COLORS.light, value);
  const accentFg = onDark >= onLight ? ACCENT_TEXT_COLORS.dark : ACCENT_TEXT_COLORS.light;
  const accentSubtle = formatHex(interpolate([colors.surface, value], "rgb")(ACCENT_SUBTLE_MIX));

  const checks: [string, string, string, number][] = [
    ...SURFACES.map(
      (surface) =>
        [`accent/${surface}`, value, colors[surface], TEXT_CONTRAST] as [
          string,
          string,
          string,
          number,
        ],
    ),
    ["accent-fg/accent", accentFg, value, TEXT_CONTRAST],
    ["fg/accent-subtle", colors.fg, accentSubtle, TEXT_CONTRAST],
    ["fg-muted/accent-subtle", colors["fg-muted"], accentSubtle, TEXT_CONTRAST],
    ["accent/surface (non-text)", value, colors.surface, NON_TEXT_CONTRAST],
  ];
  const ratios: Record<string, number> = {};
  const failing: string[] = [];
  for (const [key, fg, bg, min] of checks) {
    const ratio = contrastRatio(fg, bg);
    ratios[key] = round(ratio);
    if (ratio < min) {
      failing.push(key);
    }
  }
  if (failing.length > 0) {
    return { applied: false, reason: "low-contrast", ratios, failing };
  }
  return { applied: true, accent: value, accentFg, accentSubtle, ratios };
}
