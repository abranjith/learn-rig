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

const NEW_TAB_LINK =
  /<a href="https:\/\/([^"]+)" target="_blank" rel="noopener noreferrer">([^<]*)<\/a>/g;

/**
 * The shell shows these pages in a frame sandboxed to scripts only, where a link that opens a new
 * tab does nothing. Each such link in the page's markup becomes its title with the address as
 * plain text, so a learner can still see and copy it. Script-built links are left alone.
 */
export function plainLinks(html: string) {
  const end = html.indexOf("<script");
  const markup = end < 0 ? html : html.slice(0, end);
  const rest = end < 0 ? "" : html.slice(end);
  return (
    markup.replace(
      NEW_TAB_LINK,
      (_link, address: string, title: string) => `${title} (${address})`,
    ) + rest
  );
}
