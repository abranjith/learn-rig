/**
 * Token adapters for third-party widgets. Pure functions from {@link ThemeTokens} to the plain
 * objects each library expects. The output types are declared here structurally, so
 * `@learn-rig/ui` never depends on Mermaid, xterm or React Flow.
 */
import type { MasteryState } from "../tokens/registry.ts";
import type { ThemeTokens } from "./runtime.ts";

/** Mermaid `initialize({ theme, themeVariables })` input (the `base` theme is the only one Mermaid lets you recolor). */
export interface MermaidThemeConfig {
  readonly theme: "base";
  readonly themeVariables: Readonly<Record<string, string | boolean>>;
}

export function mermaidThemeVariables(tokens: ThemeTokens): MermaidThemeConfig {
  const c = tokens.colors;
  return {
    theme: "base",
    themeVariables: {
      darkMode: tokens.colorScheme === "dark",
      fontFamily: tokens.fonts.sans,
      background: c.surface,
      textColor: c.fg,
      titleColor: c.fg,
      lineColor: c["border-strong"],
      mainBkg: c["surface-raised"],
      nodeBorder: c["border-strong"],
      primaryColor: c["surface-raised"],
      primaryTextColor: c.fg,
      primaryBorderColor: c["border-strong"],
      secondaryColor: c["surface-sunken"],
      secondaryTextColor: c.fg,
      secondaryBorderColor: c["border-strong"],
      tertiaryColor: c.bg,
      tertiaryTextColor: c.fg,
      tertiaryBorderColor: c.border,
      clusterBkg: c["surface-sunken"],
      clusterBorder: c.border,
      edgeLabelBackground: c.surface,
      noteBkgColor: c["info-subtle"],
      noteTextColor: c.fg,
      noteBorderColor: c.info,
      actorBkg: c["surface-raised"],
      actorBorder: c["border-strong"],
      actorTextColor: c.fg,
      signalColor: c.fg,
      signalTextColor: c.fg,
    },
  };
}

/** xterm.js `ITheme`. */
export interface XtermTheme {
  readonly background: string;
  readonly foreground: string;
  readonly cursor: string;
  readonly cursorAccent: string;
  readonly selectionBackground: string;
  readonly black: string;
  readonly red: string;
  readonly green: string;
  readonly yellow: string;
  readonly blue: string;
  readonly magenta: string;
  readonly cyan: string;
  readonly white: string;
  readonly brightBlack: string;
  readonly brightRed: string;
  readonly brightGreen: string;
  readonly brightYellow: string;
  readonly brightBlue: string;
  readonly brightMagenta: string;
  readonly brightCyan: string;
  readonly brightWhite: string;
}

export function xtermTheme(tokens: ThemeTokens): XtermTheme {
  const c = tokens.colors;
  return {
    background: c["term-bg"],
    foreground: c["term-fg"],
    cursor: c["term-cursor"],
    cursorAccent: c["term-bg"],
    selectionBackground: c["term-selection"],
    black: c["term-black"],
    red: c["term-red"],
    green: c["term-green"],
    yellow: c["term-yellow"],
    blue: c["term-blue"],
    magenta: c["term-magenta"],
    cyan: c["term-cyan"],
    white: c["term-white"],
    brightBlack: c["term-bright-black"],
    brightRed: c["term-bright-red"],
    brightGreen: c["term-bright-green"],
    brightYellow: c["term-bright-yellow"],
    brightBlue: c["term-bright-blue"],
    brightMagenta: c["term-bright-magenta"],
    brightCyan: c["term-bright-cyan"],
    brightWhite: c["term-bright-white"],
  };
}

/** Colors for a React Flow concept map (background, nodes, edges, minimap, mastery). */
export interface FlowTheme {
  readonly colorMode: "light" | "dark";
  readonly background: string;
  readonly dots: string;
  readonly node: { readonly background: string; readonly border: string; readonly text: string };
  readonly edge: string;
  readonly edgeActive: string;
  readonly selection: string;
  readonly minimap: { readonly background: string; readonly mask: string; readonly node: string };
  readonly mastery: Readonly<Record<MasteryState, string>>;
  readonly fontFamily: string;
}

export function flowTheme(tokens: ThemeTokens): FlowTheme {
  const c = tokens.colors;
  return {
    colorMode: tokens.colorScheme,
    background: c.bg,
    dots: c.border,
    node: { background: c.surface, border: c["border-strong"], text: c.fg },
    edge: c["border-strong"],
    edgeActive: c.accent,
    selection: c.ring,
    minimap: { background: c.surface, mask: c.overlay, node: c["surface-sunken"] },
    mastery: {
      unseen: c["mastery-unseen"],
      studied: c["mastery-studied"],
      checked: c["mastery-checked"],
      retained: c["mastery-retained"],
      applied: c["mastery-applied"],
    },
    fontFamily: tokens.fonts.sans,
  };
}
