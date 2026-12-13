import { readFileSync } from "node:fs";
import { join } from "node:path";

/** A parsed rule of a theme file. */
export interface ThemeRule {
  readonly selectors: readonly string[];
  /** Enclosing at-rule (e.g. `@media (prefers-reduced-motion: reduce)`), if any. */
  readonly atRule?: string;
  readonly declarations: ReadonlyMap<string, string>;
}

// import.meta.dirname, not new URL(): under jsdom the global URL is jsdom's, which
// fileURLToPath rejects.
const UI_DIR = join(import.meta.dirname, "..", "..");

/** Reads a file of the ui package by its package-relative path. */
export function readUiFile(path: string): string {
  return readFileSync(join(UI_DIR, path), "utf8");
}

export function readThemeFile(file: string): string {
  return readUiFile(join("src", "themes", file));
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function parseDeclarations(body: string, where: string): Map<string, string> {
  const declarations = new Map<string, string>();
  for (const raw of body.split(";")) {
    const text = raw.trim();
    if (text === "") {
      continue;
    }
    const colon = text.indexOf(":");
    if (colon < 0) {
      throw new Error(`${where}: not a declaration: "${text}"`);
    }
    const name = text.slice(0, colon).trim();
    const value = text
      .slice(colon + 1)
      .trim()
      .replace(/\s+/g, " ");
    if (!name.startsWith("--lr-") && name !== "color-scheme") {
      throw new Error(
        `${where}: only --lr-* properties and color-scheme are allowed, got "${name}"`,
      );
    }
    if (declarations.has(name)) {
      throw new Error(`${where}: "${name}" declared twice`);
    }
    declarations.set(name, value);
  }
  return declarations;
}

/**
 * Parses the restricted shape theme files use: plain rules of custom properties, optionally
 * wrapped in one `@media` block. Anything else throws, which keeps theme files simple.
 */
export function parseThemeCss(css: string, where = "theme"): ThemeRule[] {
  const source = stripComments(css);
  const rules: ThemeRule[] = [];
  let index = 0;
  const parseBlock = (end: number, atRule: string | undefined) => {
    while (index < end) {
      const open = source.indexOf("{", index);
      if (open < 0 || open >= end) {
        if (source.slice(index, end).trim() !== "") {
          throw new Error(`${where}: unexpected text "${source.slice(index, end).trim()}"`);
        }
        index = end;
        return;
      }
      const prelude = source.slice(index, open).trim();
      if (prelude.startsWith("@")) {
        if (atRule !== undefined || !prelude.startsWith("@media")) {
          throw new Error(`${where}: only one level of @media is allowed, got "${prelude}"`);
        }
        const close = matchingBrace(source, open, where);
        index = open + 1;
        parseBlock(close, prelude);
        index = close + 1;
        continue;
      }
      const close = source.indexOf("}", open);
      const inner = source.slice(open + 1, close);
      if (inner.includes("{")) {
        throw new Error(`${where}: nested rules are not allowed in "${prelude}"`);
      }
      rules.push({
        selectors: prelude.split(",").map((selector) => selector.trim()),
        ...(atRule === undefined ? {} : { atRule }),
        declarations: parseDeclarations(inner, `${where} ${prelude}`),
      });
      index = close + 1;
    }
  };
  parseBlock(source.length, undefined);
  return rules;
}

function matchingBrace(source: string, open: number, where: string): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") {
      depth++;
    } else if (source[i] === "}") {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  throw new Error(`${where}: unbalanced braces`);
}

/** Token values of a theme file: `--lr-<name>` → value, merged over all its rules. */
export function themeTokenValues(file: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const rule of parseThemeCss(readThemeFile(file), file)) {
    for (const [name, value] of rule.declarations) {
      if (name.startsWith("--lr-")) {
        values.set(name.slice("--lr-".length), value);
      }
    }
  }
  return values;
}
