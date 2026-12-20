# Token guide

Use semantic utilities such as bg-surface, text-fg, ring-ring and rounded-lg. The names below come from packages/ui/src/tokens/registry.ts. Resolve them through packages/ui/src/styles.css and the --lr- variables in packages/ui/src/themes/*.css. Paper (light) is the default. Graphite (dark) shares the same roles.

Always use ink (on-highlight) on a vivid highlighter. Pair each soft tint with its own ink companion. Cycle chapter tints by zero-based chapter index modulo five in yellow, mint, coral, lilac, sky order. Tint a course card by mixing the manifest accent into surface with color-mix(in oklch, …). Keep text on tested contrast pairs. Mastery and game colours mark a shape alongside readable text.

Use Bricolage Grotesque for headings and Inter for body and controls. Target display 48–64, secondary headings 28–36, tertiary 20–24, reading 18 with 1.6 line height, UI 15 and small 13 px. Prefer typography variants. Use the control radius for inputs and the card radius for panels. Increase elevation from small to large as surfaces rise from the page to dialogs.

## surface

- `bg` — App background.
- `surface` — Cards and panels.
- `surface-raised` — Popovers, menus and dialogs.
- `surface-sunken` — Wells, code, inputs and hover fills.
- `overlay` — Scrim behind dialogs and sheets (alpha allowed).

## text

- `fg` — Primary text.
- `fg-muted` — Secondary text.

## line

- `border` — Dividers and decorative outlines.
- `border-strong` — Control outlines (inputs, checkboxes).
- `ring` — Focus ring.

## intent

- `primary` — Main action fill.
- `primary-fg` — Text on the main action.
- `accent` — Focus, links and selection.
- `accent-fg` — Text on a solid accent fill.
- `accent-subtle` — Tinted accent background.
- `success` — Success icons and fills.
- `success-fg` — Text on a solid success fill.
- `success-subtle` — Tinted success background.
- `warning` — Warning icons and fills.
- `warning-fg` — Text on a solid warning fill.
- `warning-subtle` — Tinted warning background.
- `danger` — Danger icons and fills.
- `danger-fg` — Text on a solid danger fill.
- `danger-subtle` — Tinted danger background.
- `diff-add-bg` — Background for an added diff line.
- `diff-add-fg` — Text for an added diff line.
- `diff-del-bg` — Background for a removed diff line.
- `diff-del-fg` — Text for a removed diff line.
- `info` — Info icons and fills.
- `info-fg` — Text on a solid info fill.
- `info-subtle` — Tinted info background.

## highlight

- `on-highlight` — Text on vivid highlighters.
- `hl-yellow` — Yellow highlighter.
- `hl-yellow-soft` — Yellow tinted background.
- `hl-yellow-ink` — Yellow text on its tint or page and card surfaces.
- `hl-mint` — Mint highlighter.
- `hl-mint-soft` — Mint tinted background.
- `hl-mint-ink` — Mint text on its tint or page and card surfaces.
- `hl-coral` — Coral highlighter.
- `hl-coral-soft` — Coral tinted background.
- `hl-coral-ink` — Coral text on its tint or page and card surfaces.
- `hl-lilac` — Lilac highlighter.
- `hl-lilac-soft` — Lilac tinted background.
- `hl-lilac-ink` — Lilac text on its tint or page and card surfaces.
- `hl-sky` — Sky highlighter.
- `hl-sky-soft` — Sky tinted background.
- `hl-sky-ink` — Sky text on its tint or page and card surfaces.

## mastery

- `mastery-unseen` — Mastery mark: not studied yet.
- `mastery-studied` — Mastery mark: layer read.
- `mastery-checked` — Mastery mark: follow-up questions answered.
- `mastery-retained` — Mastery mark: review items mature.
- `mastery-applied` — Mastery mark: boss or scenario passed.

## tier

- `tier-bronze` — Collection tier mark: bronze.
- `tier-silver` — Collection tier mark: silver.
- `tier-gold` — Collection tier mark: gold.
- `tier-foil` — Collection tier mark: foil (first sheen stop).
- `tier-foil-2` — Collection tier mark: foil (second sheen stop).

## game

- `xp` — XP mark.
- `streak` — Streak mark.
- `freeze` — Streak-freeze mark.
- `combo` — Combo meter mark.

## terminal

- `term-bg` — Terminal background.
- `term-fg` — Terminal text.
- `term-cursor` — Terminal cursor.
- `term-selection` — Terminal selection background.
- `term-black` — ANSI black.
- `term-red` — ANSI red.
- `term-green` — ANSI green.
- `term-yellow` — ANSI yellow.
- `term-blue` — ANSI blue.
- `term-magenta` — ANSI magenta.
- `term-cyan` — ANSI cyan.
- `term-white` — ANSI white.
- `term-bright-black` — ANSI bright black.
- `term-bright-red` — ANSI bright red.
- `term-bright-green` — ANSI bright green.
- `term-bright-yellow` — ANSI bright yellow.
- `term-bright-blue` — ANSI bright blue.
- `term-bright-magenta` — ANSI bright magenta.
- `term-bright-cyan` — ANSI bright cyan.
- `term-bright-white` — ANSI bright white.

## font

- `font-sans` — Body and UI font stack.
- `font-mono` — Code and terminal font stack.
- `font-display` — Display and heading font.

## length

- `reading-measure` — Maximum line length of reading text.
- `radius` — Base corner radius; sm/md/lg/xl derive from it.
- `radius-card` — Card radius.
- `spacing` — Tailwind's base spacing unit.

## duration

- `duration-fast` — Short transitions (hover, press).
- `duration-base` — Default transitions.
- `duration-slow` — Larger movements (sheets, reveals).

## easing

- `ease-standard` — Default easing.
- `ease-emphasized` — Easing for entrances and emphasis.

## shadow

- `shadow-sm` — Small elevation.
- `shadow-md` — Medium elevation.
- `shadow-lg` — Large elevation.

## Decorative illustration

- `char-soil` — Plant detail.
- `char-seed` — Plant detail.
- `char-seed-light` — Plant detail.
- `char-bark` — Plant detail.
- `char-pot` — Plant detail.
- `char-leaf` — Plant detail.
- `char-leaf-light` — Plant detail.
- `char-leaf-dark` — Plant detail.
- `char-petal` — Plant detail.
- `char-petal-light` — Plant detail.
- `char-glow` — Plant detail.
