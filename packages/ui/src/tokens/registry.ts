/**
 * The design-token registry: every token NAME lives here; every token VALUE lives in a theme
 * file (`src/themes/<id>.css`). Tests keep the two in step (plan FEAT-014, decision D2).
 *
 * Usage rules behind {@link CONTRAST_PAIRS}:
 * - Vivid hl-* fills carry only on-highlight. Use hl-*-ink only on its own soft tint, surface or bg.
 * - Other text only in `fg`, `fg-muted`, `accent` and the `*-fg` tokens.
 * - Mastery, tier and game colors are marks (dot, ring, bar, icon) next to a text label in
 *   `fg` or `fg-muted`; never text.
 * - Intent colors (`success`, `warning`, `danger`, `info`) as text only through their `*-fg`
 *   on the solid fill; on surfaces they are icons and outlines.
 *
 * This module is React-free and CSS-free so any consumer can import it.
 */

export type ColorTokenGroup =
  | "surface"
  | "text"
  | "line"
  | "highlight"
  | "intent"
  | "mastery"
  | "tier"
  | "game"
  | "illustration"
  | "terminal";

export interface ColorTokenSpec {
  readonly name: string;
  readonly group: ColorTokenGroup;
  readonly description: string;
  /** False only for tokens that may carry alpha (the dialog scrim). */
  readonly opaque: boolean;
}

function colorToken(
  name: string,
  group: ColorTokenGroup,
  description: string,
  opaque = true,
): ColorTokenSpec {
  return { name, group, description, opaque };
}

export const HIGHLIGHT_TONES = ["yellow", "mint", "coral", "lilac", "sky"] as const;
export type HighlightTone = (typeof HIGHLIGHT_TONES)[number];
const INTENTS = ["accent", "success", "warning", "danger", "info"] as const;
export const MASTERY_STATES = ["unseen", "studied", "checked", "retained", "applied"] as const;
export type MasteryState = (typeof MASTERY_STATES)[number];
export const COLLECTION_TIERS = ["bronze", "silver", "gold", "foil"] as const;
export type CollectionTier = (typeof COLLECTION_TIERS)[number];
const ANSI = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const;

export const COLOR_TOKEN_NAMES = [
  "bg",
  "surface",
  "surface-raised",
  "surface-sunken",
  "overlay",
  "fg",
  "fg-muted",
  "border",
  "border-strong",
  "ring",
  "primary",
  "primary-fg",
  "on-highlight",
  "hl-yellow",
  "hl-yellow-soft",
  "hl-yellow-ink",
  "hl-mint",
  "hl-mint-soft",
  "hl-mint-ink",
  "hl-coral",
  "hl-coral-soft",
  "hl-coral-ink",
  "hl-lilac",
  "hl-lilac-soft",
  "hl-lilac-ink",
  "hl-sky",
  "hl-sky-soft",
  "hl-sky-ink",

  "accent",
  "accent-fg",
  "accent-subtle",
  "success",
  "success-fg",
  "success-subtle",
  "warning",
  "warning-fg",
  "warning-subtle",
  "danger",
  "danger-fg",
  "danger-subtle",
  "diff-add-bg",
  "diff-add-fg",
  "diff-del-bg",
  "diff-del-fg",
  "info",
  "info-fg",
  "info-subtle",
  "mastery-unseen",
  "mastery-studied",
  "mastery-checked",
  "mastery-retained",
  "mastery-applied",
  "tier-bronze",
  "tier-silver",
  "tier-gold",
  "tier-foil",
  "tier-foil-2",
  "xp",
  "streak",
  "freeze",
  "combo",
  "char-soil",
  "char-seed",
  "char-seed-light",
  "char-bark",
  "char-pot",
  "char-leaf",
  "char-leaf-light",
  "char-leaf-dark",
  "char-petal",
  "char-petal-light",
  "char-glow",
  "term-bg",
  "term-fg",
  "term-cursor",
  "term-selection",
  "term-black",
  "term-red",
  "term-green",
  "term-yellow",
  "term-blue",
  "term-magenta",
  "term-cyan",
  "term-white",
  "term-bright-black",
  "term-bright-red",
  "term-bright-green",
  "term-bright-yellow",
  "term-bright-blue",
  "term-bright-magenta",
  "term-bright-cyan",
  "term-bright-white",
] as const;
export type ColorTokenName = (typeof COLOR_TOKEN_NAMES)[number];

const DESCRIPTIONS: Readonly<Record<ColorTokenName, readonly [ColorTokenGroup, string]>> = {
  bg: ["surface", "App background."],
  surface: ["surface", "Cards and panels."],
  "surface-raised": ["surface", "Popovers, menus and dialogs."],
  "surface-sunken": ["surface", "Wells, code, inputs and hover fills."],
  overlay: ["surface", "Scrim behind dialogs and sheets (alpha allowed)."],
  fg: ["text", "Primary text."],
  "fg-muted": ["text", "Secondary text."],
  border: ["line", "Dividers and decorative outlines."],
  "border-strong": ["line", "Control outlines (inputs, checkboxes)."],
  ring: ["line", "Focus ring."],
  primary: ["intent", "Main action fill."],
  "primary-fg": ["intent", "Text on the main action."],
  "on-highlight": ["highlight", "Text on vivid highlighters."],
  "hl-yellow": ["highlight", "Yellow highlighter."],
  "hl-yellow-soft": ["highlight", "Yellow tinted background."],
  "hl-yellow-ink": ["highlight", "Yellow text on its tint or page and card surfaces."],
  "hl-mint": ["highlight", "Mint highlighter."],
  "hl-mint-soft": ["highlight", "Mint tinted background."],
  "hl-mint-ink": ["highlight", "Mint text on its tint or page and card surfaces."],
  "hl-coral": ["highlight", "Coral highlighter."],
  "hl-coral-soft": ["highlight", "Coral tinted background."],
  "hl-coral-ink": ["highlight", "Coral text on its tint or page and card surfaces."],
  "hl-lilac": ["highlight", "Lilac highlighter."],
  "hl-lilac-soft": ["highlight", "Lilac tinted background."],
  "hl-lilac-ink": ["highlight", "Lilac text on its tint or page and card surfaces."],
  "hl-sky": ["highlight", "Sky highlighter."],
  "hl-sky-soft": ["highlight", "Sky tinted background."],
  "hl-sky-ink": ["highlight", "Sky text on its tint or page and card surfaces."],
  accent: ["intent", "Focus, links and selection."],
  "accent-fg": ["intent", "Text on a solid accent fill."],
  "accent-subtle": ["intent", "Tinted accent background."],
  success: ["intent", "Success icons and fills."],
  "success-fg": ["intent", "Text on a solid success fill."],
  "success-subtle": ["intent", "Tinted success background."],
  warning: ["intent", "Warning icons and fills."],
  "warning-fg": ["intent", "Text on a solid warning fill."],
  "warning-subtle": ["intent", "Tinted warning background."],
  danger: ["intent", "Danger icons and fills."],
  "danger-fg": ["intent", "Text on a solid danger fill."],
  "danger-subtle": ["intent", "Tinted danger background."],
  "diff-add-bg": ["intent", "Background for an added diff line."],
  "diff-add-fg": ["intent", "Text for an added diff line."],
  "diff-del-bg": ["intent", "Background for a removed diff line."],
  "diff-del-fg": ["intent", "Text for a removed diff line."],
  info: ["intent", "Info icons and fills."],
  "info-fg": ["intent", "Text on a solid info fill."],
  "info-subtle": ["intent", "Tinted info background."],
  "mastery-unseen": ["mastery", "Mastery mark: not studied yet."],
  "mastery-studied": ["mastery", "Mastery mark: layer read."],
  "mastery-checked": ["mastery", "Mastery mark: follow-up questions answered."],
  "mastery-retained": ["mastery", "Mastery mark: review items mature."],
  "mastery-applied": ["mastery", "Mastery mark: boss or scenario passed."],
  "tier-bronze": ["tier", "Collection tier mark: bronze."],
  "tier-silver": ["tier", "Collection tier mark: silver."],
  "tier-gold": ["tier", "Collection tier mark: gold."],
  "tier-foil": ["tier", "Collection tier mark: foil (first sheen stop)."],
  "tier-foil-2": ["tier", "Collection tier mark: foil (second sheen stop)."],
  xp: ["game", "XP mark."],
  streak: ["game", "Streak mark."],
  freeze: ["game", "Streak-freeze mark."],
  combo: ["game", "Combo meter mark."],
  "char-soil": ["illustration", "Plant soil."],
  "char-seed": ["illustration", "Plant seed."],
  "char-seed-light": ["illustration", "Plant seed-light."],
  "char-bark": ["illustration", "Plant bark."],
  "char-pot": ["illustration", "Plant pot."],
  "char-leaf": ["illustration", "Plant leaf."],
  "char-leaf-light": ["illustration", "Plant leaf-light."],
  "char-leaf-dark": ["illustration", "Plant leaf-dark."],
  "char-petal": ["illustration", "Plant petal."],
  "char-petal-light": ["illustration", "Plant petal-light."],
  "char-glow": ["illustration", "Plant glow."],
  "term-bg": ["terminal", "Terminal background."],
  "term-fg": ["terminal", "Terminal text."],
  "term-cursor": ["terminal", "Terminal cursor."],
  "term-selection": ["terminal", "Terminal selection background."],
  "term-black": ["terminal", "ANSI black."],
  "term-red": ["terminal", "ANSI red."],
  "term-green": ["terminal", "ANSI green."],
  "term-yellow": ["terminal", "ANSI yellow."],
  "term-blue": ["terminal", "ANSI blue."],
  "term-magenta": ["terminal", "ANSI magenta."],
  "term-cyan": ["terminal", "ANSI cyan."],
  "term-white": ["terminal", "ANSI white."],
  "term-bright-black": ["terminal", "ANSI bright black."],
  "term-bright-red": ["terminal", "ANSI bright red."],
  "term-bright-green": ["terminal", "ANSI bright green."],
  "term-bright-yellow": ["terminal", "ANSI bright yellow."],
  "term-bright-blue": ["terminal", "ANSI bright blue."],
  "term-bright-magenta": ["terminal", "ANSI bright magenta."],
  "term-bright-cyan": ["terminal", "ANSI bright cyan."],
  "term-bright-white": ["terminal", "ANSI bright white."],
};

/** Every color token, in registry order. CSS variable `--lr-<name>`, Tailwind color `<name>`. */
export const COLOR_TOKENS: readonly ColorTokenSpec[] = COLOR_TOKEN_NAMES.map((name) => {
  const [group, description] = DESCRIPTIONS[name];
  return colorToken(name, group, description, name !== "overlay");
});

export type ScalarTokenKind = "font" | "length" | "duration" | "easing" | "shadow";

export interface ScalarTokenSpec {
  readonly name: string;
  readonly kind: ScalarTokenKind;
  /** True when each theme file must define it (it contains colors, e.g. shadows). */
  readonly themed: boolean;
  readonly description: string;
}

export const SCALAR_TOKEN_NAMES = [
  "font-sans",
  "font-mono",
  "reading-measure",
  "radius",
  "radius-card",
  "font-display",
  "spacing",
  "duration-fast",
  "duration-base",
  "duration-slow",
  "ease-standard",
  "ease-emphasized",
  "shadow-sm",
  "shadow-md",
  "shadow-lg",
] as const;
export type ScalarTokenName = (typeof SCALAR_TOKEN_NAMES)[number];

const SCALARS: Readonly<Record<ScalarTokenName, readonly [ScalarTokenKind, boolean, string]>> = {
  "font-sans": ["font", false, "Body and UI font stack."],
  "font-mono": ["font", false, "Code and terminal font stack."],
  "reading-measure": ["length", false, "Maximum line length of reading text."],
  "radius-card": ["length", false, "Card radius."],
  "font-display": ["font", false, "Display and heading font."],
  radius: ["length", false, "Base corner radius; sm/md/lg/xl derive from it."],
  spacing: ["length", false, "Tailwind's base spacing unit."],
  "duration-fast": ["duration", false, "Short transitions (hover, press)."],
  "duration-base": ["duration", false, "Default transitions."],
  "duration-slow": ["duration", false, "Larger movements (sheets, reveals)."],
  "ease-standard": ["easing", false, "Default easing."],
  "ease-emphasized": ["easing", false, "Easing for entrances and emphasis."],
  "shadow-sm": ["shadow", true, "Small elevation."],
  "shadow-md": ["shadow", true, "Medium elevation."],
  "shadow-lg": ["shadow", true, "Large elevation."],
};

export const SCALAR_TOKENS: readonly ScalarTokenSpec[] = SCALAR_TOKEN_NAMES.map((name) => {
  const [kind, themed, description] = SCALARS[name];
  return { name, kind, themed, description };
});

/** Scalar tokens every theme file must define. */
export const THEMED_SCALAR_TOKENS: readonly ScalarTokenName[] = SCALAR_TOKENS.filter(
  (token) => token.themed,
).map((token) => token.name as ScalarTokenName);

/** WCAG 2.2 AA minimums: text (SC 1.4.3) and non-text UI (SC 1.4.11). */
export const TEXT_CONTRAST = 4.5;
export const NON_TEXT_CONTRAST = 3;

export interface ContrastPair {
  readonly fg: ColorTokenName;
  readonly bg: ColorTokenName;
  readonly min: number;
  readonly reason: string;
}

const SURFACES = ["bg", "surface", "surface-raised", "surface-sunken"] as const;
const CARD_SURFACES = ["surface", "surface-raised"] as const;

function buildPairs(): ContrastPair[] {
  const pairs: ContrastPair[] = [];
  const add = (
    fgs: readonly ColorTokenName[],
    bgs: readonly ColorTokenName[],
    min: number,
    reason: string,
  ) => {
    for (const fg of fgs) {
      for (const bg of bgs) {
        pairs.push({ fg, bg, min, reason });
      }
    }
  };
  add(["fg", "fg-muted"], SURFACES, TEXT_CONTRAST, "body text");
  add(["fg"], ["border"], NON_TEXT_CONTRAST, "XP ring on its track");
  add(["accent"], SURFACES, TEXT_CONTRAST, "links and accent text");
  add(["primary-fg"], ["primary"], TEXT_CONTRAST, "primary action");
  add(["primary"], SURFACES, NON_TEXT_CONTRAST, "control boundary");
  add(["hl-yellow"], ["on-highlight"], TEXT_CONTRAST, "next topic");
  for (const tone of HIGHLIGHT_TONES) {
    add(["border-strong"], [`hl-${tone}-soft`], NON_TEXT_CONTRAST, "map connectors");
    add(["on-highlight"], [`hl-${tone}`], TEXT_CONTRAST, "highlighter");
    add(["fg", "fg-muted"], [`hl-${tone}-soft`], TEXT_CONTRAST, "tint");
    add([`hl-${tone}-ink`], [`hl-${tone}-soft`, "surface", "bg"], TEXT_CONTRAST, "highlighter ink");
  }
  for (const intent of INTENTS) {
    add([`${intent}-fg` as ColorTokenName], [intent], TEXT_CONTRAST, "text on a solid fill");
    add(["fg", "fg-muted"], [`${intent}-subtle` as ColorTokenName], TEXT_CONTRAST, "tinted fill");
  }
  add(["success", "warning", "danger", "info"], SURFACES, NON_TEXT_CONTRAST, "intent icons");
  add(["diff-add-fg"], ["diff-add-bg"], TEXT_CONTRAST, "added diff lines");
  add(["diff-del-fg"], ["diff-del-bg"], TEXT_CONTRAST, "removed diff lines");
  add(["border-strong", "ring"], SURFACES, NON_TEXT_CONTRAST, "control outlines and focus");
  const marks = COLOR_TOKENS.filter(
    (token) => token.group === "mastery" || token.group === "tier" || token.group === "game",
  ).map((token) => token.name as ColorTokenName);
  add(marks, CARD_SURFACES, NON_TEXT_CONTRAST, "marks next to a label");
  const ansi = ANSI.filter((name) => name !== "black" && name !== "white").flatMap((name) => [
    `term-${name}` as ColorTokenName,
    `term-bright-${name}` as ColorTokenName,
  ]);
  add(["term-fg", ...ansi], ["term-bg"], TEXT_CONTRAST, "terminal text");
  return pairs;
}

/** Every foreground/background pair a theme must satisfy. */
export const CONTRAST_PAIRS: readonly ContrastPair[] = buildPairs();

/** CSS custom property for a token: `--lr-<name>`. */
export function tokenVar(name: ColorTokenName | ScalarTokenName): string {
  return `--lr-${name}`;
}
