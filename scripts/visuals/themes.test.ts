import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { plainLinks, readTokens, themePage, VARIABLE_TOKENS } from "./themes.ts";

const page =
  '<!doctype html>\n<html lang="en"><head><style>:root{--bg:#fff}</style></head><body></body></html>';
const tokens = new Map(Object.values(VARIABLE_TOKENS).map((token) => [token, `var-${token}`]));

describe("visual theming", () => {
  it("reads --lr-* declarations without their prefix", () => {
    const read = readTokens(
      ":root{ --lr-bg: #f5f5f0; --lr-fg-muted:oklch(0.5 0 0) ; --other: 1; }",
    );
    expect([...read]).toEqual([
      ["bg", "#f5f5f0"],
      ["fg-muted", "oklch(0.5 0 0)"],
    ]);
  });

  it("pins the theme and maps every page variable to a token after the renderer's styles", () => {
    const themed = themePage(page, "dark", tokens);
    expect(themed).toContain('<html lang="en" data-theme="dark">');
    expect(themed).toContain(':root[data-theme="dark"]{--bg:var-bg;--panel:var-surface;');
    expect(themed).toContain("color-scheme:dark}</style></head>");
    expect(themed.indexOf("--bg:#fff")).toBeLessThan(themed.indexOf("--bg:var-bg"));
    for (const variable of Object.keys(VARIABLE_TOKENS)) expect(themed).toContain(`--${variable}:`);
  });

  it("fails on a missing token or an unexpected page shape", () => {
    const partial = new Map(tokens);
    partial.delete("accent");
    expect(() => themePage(page, "light", partial)).toThrow("--lr-accent");
    expect(() => themePage(page.replace(' lang="en"', ""), "light", tokens)).toThrow("page shape");
    expect(() => themePage(`${page}</head>`, "light", tokens)).toThrow("page shape");
  });

  it.each(["light", "dark"] as const)("finds every mapped token in the %s theme", async (theme) => {
    const css = await readFile(
      new URL(`../../packages/ui/src/themes/${theme}.css`, import.meta.url),
      "utf8",
    );
    expect(() => themePage(page, theme, readTokens(css))).not.toThrow();
  });

  it("turns new-tab links in the markup into plain text, since the sandboxed frame can't open them", () => {
    const html =
      '<main><li><a href="https://en.wikipedia.org/wiki/Testing_effect" target="_blank" rel="noopener noreferrer">Testing effect</a></li>' +
      '<a href="#term-topic">topic</a></main>' +
      '<script>a.target=\'_blank\';const x=\'<a href="https://e.org" target="_blank" rel="noopener noreferrer">x</a>\';</script>';
    const plain = plainLinks(html);
    expect(plain).toContain("<li>Testing effect (en.wikipedia.org/wiki/Testing_effect)</li>");
    expect(plain).toContain('<a href="#term-topic">topic</a>');
    expect(plain).toContain("<script>a.target='_blank';const x='<a href=\"https://e.org\"");
    expect(plainLinks("<p>no links</p>")).toBe("<p>no links</p>");
  });

  it("leaves no new-tab link in the committed walkthrough markup", async () => {
    for (const theme of ["light", "dark"]) {
      const html = await readFile(
        new URL(`../../apps/web/public/visuals/how-it-works/${theme}.html`, import.meta.url),
        "utf8",
      );
      expect(html.slice(0, html.indexOf("<script"))).not.toContain('target="_blank"');
    }
  });
});
