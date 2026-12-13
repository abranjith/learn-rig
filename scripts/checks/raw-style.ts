import { z } from "zod";
import { inScope, matchesAny } from "./glob.ts";
import { stripComments } from "./strip-comments.ts";
import { type SourceFile, splitLines, type Violation } from "./types.ts";

export const styleRulesSchema = z.object({
  $comment: z.string().optional(),
  scan: z.array(z.string()).min(1),
  themeFiles: z.array(z.string()).default([]),
  allow: z
    .array(z.object({ file: z.string(), match: z.string(), reason: z.string().min(1) }))
    .default([]),
});
export type StyleRules = z.infer<typeof styleRulesSchema>;

const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const COLOR_UTILITIES =
  "bg|text|border(?:-[trblxyse])?|ring-offset|ring|outline|fill|stroke|from|via|to|divide|placeholder|caret|accent|decoration|shadow|inset-shadow|inset-ring";
const COLOR_FUNCTION = "(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\\(";
const ARBITRARY_COLOR = `\\[(?:#[0-9a-fA-F]{3,8}|${COLOR_FUNCTION}[^\\]]*)\\]`;

/** Tailwind palette utilities (`bg-blue-500`, `hover:text-white/50`, `bg-[#f00]`). */
const PALETTE_UTILITY = new RegExp(
  `(?<![\\w-])(?:[\\w-]+:)*(?:${COLOR_UTILITIES})-(?:(?:${PALETTE})-\\d{2,3}|black|white|${ARBITRARY_COLOR})(?:\\/\\d{1,3})?(?![\\w-])`,
  "g",
);
const HEX_COLOR = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const COLOR_FUNCTION_CALL = new RegExp(`(?<![\\w-])${COLOR_FUNCTION}`, "g");
/**
 * Numeric motion utilities (`duration-150`, `hover:delay-75`, `duration-[250ms]`, `animate-[spin_1s]`)
 * bypass the motion tokens, so calm mode and reduced motion would not apply.
 */
const MOTION_UTILITY =
  /(?<![\w-])(?:[\w-]+:)*(?:(?:duration|delay)-(?:\d+|\[[^\]]*\])|animate-\[[^\]]*\])(?![\w-])/g;
/** CSS transition or animation declarations with a literal time (`transition: opacity 200ms`). */
const MOTION_DECLARATION =
  /(?<![\w-])(?:transition|animation)(?:-duration|-delay)?\s*:[^;{}]*?(?<![\w.-])\d*\.?\d+m?s(?![\w-])/g;
const MOTION_MESSAGE =
  "Use a motion token (`motion-fast|base|slow`, `animate-*` from @learn-rig/ui) so calm mode and reduced motion apply (plan FEAT-014).";

/** A hex-looking value that is really a link target or element id (`href="#add"`). */
const LINK_TARGET_BEFORE = /(?:href|to|id|hash|htmlFor|for)\s*[=:]\s*\{?\s*["'`]$/;

interface Hit {
  readonly index: number;
  readonly match: string;
  readonly message: string;
}

function findHits(line: string, isCss: boolean): Hit[] {
  const hits: Hit[] = [];
  const overlaps = (index: number) =>
    hits.some((hit) => index >= hit.index && index < hit.index + hit.match.length);

  for (const match of line.matchAll(PALETTE_UTILITY)) {
    hits.push({
      index: match.index,
      match: match[0],
      message: `Raw palette utility "${match[0]}". Use a semantic token class from @learn-rig/ui (plan §8).`,
    });
  }
  for (const match of line.matchAll(HEX_COLOR)) {
    if (overlaps(match.index)) {
      continue;
    }
    const before = line.slice(0, match.index);
    const isColor = isCss
      ? before.includes(":") && !line.trimEnd().endsWith("{")
      : !LINK_TARGET_BEFORE.test(before);
    if (isColor) {
      hits.push({
        index: match.index,
        match: match[0],
        message: `Hex color "${match[0]}" outside a theme file. Define it as a token in packages/ui/src/themes (plan §8).`,
      });
    }
  }
  for (const match of line.matchAll(COLOR_FUNCTION_CALL)) {
    if (!overlaps(match.index)) {
      hits.push({
        index: match.index,
        match: match[0],
        message: `Color function "${match[0]}…" outside a theme file. Define it as a token in packages/ui/src/themes (plan §8).`,
      });
    }
  }
  for (const match of line.matchAll(MOTION_UTILITY)) {
    if (!overlaps(match.index)) {
      hits.push({
        index: match.index,
        match: match[0],
        message: `Raw motion "${match[0]}". ${MOTION_MESSAGE}`,
      });
    }
  }
  if (isCss) {
    for (const match of line.matchAll(MOTION_DECLARATION)) {
      if (!overlaps(match.index)) {
        hits.push({
          index: match.index,
          match: match[0],
          message: `Raw motion "${match[0]}". ${MOTION_MESSAGE}`,
        });
      }
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

/** Reports raw colors and raw motion in UI code outside theme files. */
export function checkRawStyle(files: readonly SourceFile[], rules: StyleRules): Violation[] {
  const violations: Violation[] = [];
  for (const file of files) {
    if (!inScope(file.path, rules) || matchesAny(file.path, rules.themeFiles)) {
      continue;
    }
    const isCss = file.path.endsWith(".css");
    const code = stripComments(file.text, isCss ? "css" : "js");
    splitLines(code).forEach((line, index) => {
      for (const hit of findHits(line, isCss)) {
        const allowed = rules.allow.some(
          (entry) => entry.file === file.path && entry.match === hit.match,
        );
        if (!allowed) {
          violations.push({
            check: "raw-style",
            file: file.path,
            line: index + 1,
            match: hit.match,
            message: hit.message,
          });
        }
      }
    });
  }
  return violations;
}
