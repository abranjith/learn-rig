import { describe, expect, it } from "vitest";
import { isThemePreference, THEMES } from "../src/themes/registry.ts";
import { checkContrastPairs, contrastRatio } from "../src/tokens/contrast.ts";
import {
  COLOR_TOKEN_NAMES,
  COLOR_TOKENS,
  CONTRAST_PAIRS,
  type ColorTokenName,
  HIGHLIGHT_TONES,
  NON_TEXT_CONTRAST,
  SCALAR_TOKEN_NAMES,
  SCALAR_TOKENS,
  TEXT_CONTRAST,
  THEMED_SCALAR_TOKENS,
  tokenVar,
} from "../src/tokens/registry.ts";
import { parseThemeCss, readThemeFile, readUiFile, themeTokenValues } from "./support/theme-css.ts";

const STYLES = readUiFile("src/styles.css");
const HEX6 = /^#[0-9a-f]{6}$/;
const HEX8 = /^#[0-9a-f]{8}$/;

function colorValues(file: string): Partial<Record<ColorTokenName, string>> {
  const values = themeTokenValues(file);
  const result: Partial<Record<ColorTokenName, string>> = {};
  for (const name of COLOR_TOKEN_NAMES) {
    const value = values.get(name);
    if (value !== undefined) {
      result[name] = value;
    }
  }
  return result;
}

describe("token registry", () => {
  it("has unique kebab-case names across colors and scalars", () => {
    const names = [...COLOR_TOKEN_NAMES, ...SCALAR_TOKEN_NAMES];
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name).toMatch(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
    }
  });

  it("describes every color token, and only the overlay may carry alpha", () => {
    expect(COLOR_TOKENS.map((token) => token.name)).toEqual([...COLOR_TOKEN_NAMES]);
    expect(COLOR_TOKENS.filter((token) => !token.opaque).map((token) => token.name)).toEqual([
      "overlay",
    ]);
    for (const token of [...COLOR_TOKENS, ...SCALAR_TOKENS]) {
      expect(token.description.length).toBeGreaterThan(0);
    }
  });

  it("builds contrast pairs from registered tokens with WCAG AA minimums only", () => {
    const known = new Set<string>(COLOR_TOKEN_NAMES);
    expect(CONTRAST_PAIRS.length).toBeGreaterThan(50);
    for (const pair of CONTRAST_PAIRS) {
      expect(known.has(pair.fg), pair.fg).toBe(true);
      expect(known.has(pair.bg), pair.bg).toBe(true);
      expect([TEXT_CONTRAST, NON_TEXT_CONTRAST]).toContain(pair.min);
    }
    const keys = CONTRAST_PAIRS.map((pair) => `${pair.fg}/${pair.bg}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("checks body text, solid fills, marks and the terminal", () => {
    const has = (fg: string, bg: string, min: number) =>
      CONTRAST_PAIRS.some((pair) => pair.fg === fg && pair.bg === bg && pair.min === min);
    expect(has("fg-muted", "surface-sunken", 4.5)).toBe(true);
    expect(THEMES.map(({ id, label }) => [id, label])).toEqual([
      ["light", "Paper"],
      ["dark", "Graphite"],
    ]);
    expect(isThemePreference("light")).toBe(true);
    expect(has("primary-fg", "primary", 4.5)).toBe(true);
    for (const surface of ["bg", "surface", "surface-raised", "surface-sunken"])
      expect(has("primary", surface, 3)).toBe(true);
    expect(COLOR_TOKEN_NAMES.filter((name) => name.startsWith("hl-"))).toEqual(
      HIGHLIGHT_TONES.flatMap((tone) => ["", "-soft", "-ink"].map((end) => `hl-${tone}${end}`)),
    );
    for (const tone of HIGHLIGHT_TONES) {
      const fill = `hl-${tone}`;
      expect(has("on-highlight", fill, 4.5)).toBe(true);
      for (const text of ["fg", "fg-muted"]) expect(has(text, `${fill}-soft`, 4.5)).toBe(true);
      for (const bg of [`${fill}-soft`, "surface", "bg"])
        expect(has(`${fill}-ink`, bg, 4.5)).toBe(true);
    }
    expect(has("accent", "bg", 4.5)).toBe(true);
    expect(has("warning-fg", "warning", 4.5)).toBe(true);
    expect(has("fg", "danger-subtle", 4.5)).toBe(true);
    expect(has("diff-add-fg", "diff-add-bg", 4.5)).toBe(true);
    expect(has("diff-del-fg", "diff-del-bg", 4.5)).toBe(true);
    expect(has("ring", "surface", 3)).toBe(true);
    expect(has("tier-foil-2", "surface-raised", 3)).toBe(true);
    expect(has("term-bright-cyan", "term-bg", 4.5)).toBe(true);
    // ANSI black and white are exempt: one of them is always near the terminal background.
    expect(CONTRAST_PAIRS.some((pair) => pair.fg === "term-black")).toBe(false);
    expect(CONTRAST_PAIRS.some((pair) => pair.fg === "term-bright-white")).toBe(false);
  });

  it("names CSS variables with the --lr- prefix", () => {
    expect(tokenVar("fg-muted")).toBe("--lr-fg-muted");
    expect(tokenVar("duration-base")).toBe("--lr-duration-base");
  });
});

describe("contrast math", () => {
  it("returns 21 for black on white and 1 for a color on itself", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#3451b2", "#3451b2")).toBeCloseTo(1, 5);
  });

  it("is symmetric and accepts any CSS color syntax", () => {
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(contrastRatio("white", "#777"), 5);
  });

  it("throws on an unparsable color", () => {
    expect(() => contrastRatio("not-a-color", "#ffffff")).toThrow(/not-a-color/);
    expect(() => contrastRatio("#ffffff", "")).toThrow(TypeError);
  });

  it("reports failing and missing pairs with rounded ratios", () => {
    const failures = checkContrastPairs({ fg: "#777777", bg: "#ffffff" }, [
      { fg: "fg", bg: "bg", min: 4.5, reason: "text" },
      { fg: "fg", bg: "surface", min: 4.5, reason: "text" },
      { fg: "fg", bg: "bg", min: 3, reason: "non-text" },
    ]);
    expect(failures).toEqual([
      { fg: "fg", bg: "bg", ratio: 4.48, min: 4.5 },
      { fg: "fg", bg: "surface", ratio: Number.NaN, min: 4.5 },
    ]);
  });

  it("returns no failures for an empty pair list", () => {
    expect(checkContrastPairs({}, [])).toEqual([]);
  });
});

describe.each(THEMES.map((theme) => [theme.id, theme.file] as const))("theme %s", (id, file) => {
  it("defines exactly the color tokens and the themed scalars", () => {
    const defined = [...themeTokenValues(file).keys()].sort();
    const expected = [...COLOR_TOKEN_NAMES, ...THEMED_SCALAR_TOKENS].sort();
    expect(defined).toEqual(expected);
  });

  it("uses lowercase hex colors, with alpha only where allowed", () => {
    const values = themeTokenValues(file);
    for (const token of COLOR_TOKENS) {
      const value = values.get(token.name) ?? "";
      const ok = HEX6.test(value) || (!token.opaque && HEX8.test(value));
      expect(ok, `${id}: --lr-${token.name} = "${value}"`).toBe(true);
    }
  });

  it("meets every contrast pair (WCAG 2.2 AA)", () => {
    const failures = checkContrastPairs(colorValues(file), CONTRAST_PAIRS);
    const report = failures.map(
      (failure) => `${id}: ${failure.fg} on ${failure.bg} = ${failure.ratio} (min ${failure.min})`,
    );
    expect(report).toEqual([]);
  });

  it("sets its color-scheme and selects with a data-theme attribute", () => {
    const rules = parseThemeCss(readThemeFile(file), file);
    expect(rules).toHaveLength(1);
    const [rule] = rules;
    expect(rule?.selectors).toContain(`[data-theme="${id}"]`);
    const scheme = THEMES.find((theme) => theme.id === id)?.colorScheme;
    expect(rule?.declarations.get("color-scheme")).toBe(scheme);
  });
});

describe("theme files", () => {
  it("light is the fallback before the runtime sets data-theme", () => {
    const [rule] = parseThemeCss(readThemeFile("light.css"), "light.css");
    expect(rule?.selectors).toContain(":root:not([data-theme])");
  });

  it("foundation.css defines the theme-independent non-motion scalars", () => {
    const defined = [...themeTokenValues("foundation.css").keys()].sort();
    const expected = SCALAR_TOKENS.filter(
      (token) => !token.themed && token.kind !== "duration" && token.kind !== "easing",
    )
      .map((token) => token.name)
      .sort();
    expect(defined).toEqual(expected);
  });

  it("rejects anything but custom-property rules", () => {
    expect(() => parseThemeCss("a { color: red; }")).toThrow(/only --lr-\*/);
    expect(() => parseThemeCss("a { --lr-x: 1; --lr-x: 2; }")).toThrow(/twice/);
    expect(() => parseThemeCss("a { b { --lr-x: 1; } }")).toThrow(/nested/);
    expect(() => parseThemeCss("@supports (x) { a { --lr-x: 1; } }")).toThrow(/@media/);
    expect(() => parseThemeCss("a { --lr-x: 1; } stray")).toThrow(/unexpected/);
  });
});

describe("Tailwind mapping in styles.css", () => {
  const themeBlock = /@theme inline \{([\s\S]*?)\n\}/.exec(STYLES)?.[1] ?? "";

  it("maps exactly the registered color tokens", () => {
    const mapped = [...themeBlock.matchAll(/--color-([a-z0-9-]+): var\(--lr-([a-z0-9-]+)\)/g)];
    for (const match of mapped) {
      expect(match[1]).toBe(match[2]);
    }
    expect(mapped.map((match) => match[1]).sort()).toEqual([...COLOR_TOKEN_NAMES].sort());
  });

  it("removes the default palette and maps every scalar token it uses", () => {
    expect(themeBlock).toContain("--color-*: initial;");
    const referenced = new Set(
      [...STYLES.matchAll(/var\(--lr-([a-z0-9-]+)\)/g)].map((match) => match[1]),
    );
    for (const name of SCALAR_TOKEN_NAMES) {
      expect(referenced.has(name), `--lr-${name} is not used by styles.css`).toBe(true);
    }
  });
});

describe("motion tokens", () => {
  const rules = parseThemeCss(readThemeFile("motion.css"), "motion.css");
  const durations = SCALAR_TOKENS.filter((token) => token.kind === "duration").map(
    (token) => `--lr-${token.name}`,
  );

  it("defines every duration and easing token by default", () => {
    const defaults = rules.find(
      (rule) => rule.atRule === undefined && rule.selectors.join() === ":root",
    );
    const motion = SCALAR_TOKENS.filter(
      (token) => token.kind === "duration" || token.kind === "easing",
    ).map((token) => `--lr-${token.name}`);
    expect([...(defaults?.declarations.keys() ?? [])].sort()).toEqual(motion.sort());
    for (const name of durations) {
      expect(defaults?.declarations.get(name)).toMatch(/^[1-9]\d*ms$/);
    }
  });

  it.each([
    [
      "calm mode",
      (rule: (typeof rules)[number]) => rule.selectors.includes(':root[data-calm="true"]'),
    ],
    [
      "reduced motion",
      (rule: (typeof rules)[number]) =>
        rule.atRule === "@media (prefers-reduced-motion: reduce)" &&
        rule.selectors.includes(":root"),
    ],
  ] as const)("sets every duration to 0ms in %s", (_label, select) => {
    const rule = rules.find(select);
    expect(rule).toBeDefined();
    for (const name of durations) {
      expect(rule?.declarations.get(name)).toBe("0ms");
    }
    expect(rule?.declarations.size).toBe(durations.length);
  });

  it("runs every animation on a duration token and removes the default animations", () => {
    const animations = [...STYLES.matchAll(/--animate-([a-z0-9-]+): ([^;]+);/g)];
    expect(STYLES).toContain("--animate-*: initial;");
    expect(animations.length).toBeGreaterThanOrEqual(5);
    for (const [, name, value] of animations) {
      expect(value, `animate-${name}`).toMatch(/var\(--lr-duration-(fast|base|slow)\)/);
      expect(value, `animate-${name}`).not.toMatch(/\d(ms|s)\b/);
    }
  });

  it("maps the default transition and the motion utilities to the tokens", () => {
    expect(STYLES).toContain("--default-transition-duration: var(--lr-duration-base);");
    for (const speed of ["fast", "base", "slow"]) {
      expect(STYLES).toMatch(
        new RegExp(
          `@utility motion-${speed} \\{\\s*transition-duration: var\\(--lr-duration-${speed}\\);`,
        ),
      );
    }
    expect(STYLES).toContain(
      '@custom-variant calm (&:where([data-calm="true"], [data-calm="true"] *));',
    );
  });
});
