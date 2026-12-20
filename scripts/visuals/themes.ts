/**
 * Maps visual-explainer's page variables to learn-rig tokens, so a rendered walkthrough matches
 * Paper (light) and Graphite (dark). Token values are read from the theme files at build time;
 * no colour is written here (plan §8: raw colours live only in theme files).
 */
export const VARIABLE_TOKENS: Readonly<Record<string, string>> = {
  bg: "bg",
  panel: "surface",
  ink: "fg",
  muted: "fg-muted",
  line: "border",
  soft: "surface-sunken",
  accent: "accent",
  on: "accent-fg",
  blue: "hl-sky-ink",
  violet: "hl-lilac-ink",
  green: "hl-mint-ink",
  amber: "hl-yellow-ink",
  red: "hl-coral-ink",
  teal: "hl-mint-ink",
  grey: "border-strong",
  track: "surface-sunken",
};

export type VisualTheme = "light" | "dark";

/** `--lr-name: value;` declarations of one theme file, without the prefix. */
export function readTokens(css: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const [, name, value] of css.matchAll(/--lr-([a-z0-9-]+)\s*:\s*([^;]+);/g))
    if (name && value) tokens.set(name, value.trim());
  return tokens;
}

/** The rendered page pinned to one theme, with its variables mapped to that theme's tokens. */
export function themePage(html: string, theme: VisualTheme, tokens: ReadonlyMap<string, string>) {
  const declarations = Object.entries(VARIABLE_TOKENS).map(([variable, token]) => {
    const value = tokens.get(token);
    if (!value) throw new Error(`Theme ${theme} has no --lr-${token} token`);
    return `--${variable}:${value}`;
  });
  const style = `<style>:root[data-theme="${theme}"]{${declarations.join(";")};color-scheme:${theme}}</style>`;
  if (!/<html lang="en">/.test(html) || html.split("</head>").length !== 2)
    throw new Error('Unexpected page shape: expected one <html lang="en"> and one </head>');
  return html
    .replace('<html lang="en">', `<html lang="en" data-theme="${theme}">`)
    .replace("</head>", `${style}</head>`);
}
