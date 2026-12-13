import { parse, wcagContrast } from "culori";
import type { ColorTokenName, ContrastPair } from "./registry.ts";

/**
 * WCAG 2.x contrast ratio of two CSS colors (1 to 21). Throws on an unparsable color: inputs
 * here come from code and theme files, never from rig content.
 */
export function contrastRatio(a: string, b: string): number {
  const first = parse(a);
  const second = parse(b);
  if (first === undefined) {
    throw new TypeError(`contrastRatio: cannot parse color "${a}"`);
  }
  if (second === undefined) {
    throw new TypeError(`contrastRatio: cannot parse color "${b}"`);
  }
  return wcagContrast(first, second);
}

export interface ContrastFailure {
  readonly fg: ColorTokenName;
  readonly bg: ColorTokenName;
  /** Measured ratio, rounded to two decimals; `NaN` when a value is missing. */
  readonly ratio: number;
  readonly min: number;
}

/** Returns the pairs that miss their minimum (a missing value counts as a failure). */
export function checkContrastPairs(
  values: Readonly<Partial<Record<ColorTokenName, string>>>,
  pairs: readonly ContrastPair[],
): ContrastFailure[] {
  const failures: ContrastFailure[] = [];
  for (const pair of pairs) {
    const fg = values[pair.fg];
    const bg = values[pair.bg];
    if (fg === undefined || bg === undefined) {
      failures.push({ fg: pair.fg, bg: pair.bg, ratio: Number.NaN, min: pair.min });
      continue;
    }
    const ratio = contrastRatio(fg, bg);
    if (ratio < pair.min) {
      failures.push({
        fg: pair.fg,
        bg: pair.bg,
        ratio: Math.round(ratio * 100) / 100,
        min: pair.min,
      });
    }
  }
  return failures;
}
