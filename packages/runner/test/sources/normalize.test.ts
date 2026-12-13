import { describe, expect, it } from "vitest";
import {
  hashSourceText,
  htmlToText,
  normalizeSourceText,
  SOURCE_NORMALIZATION_VERSION,
} from "../../src/sources/normalize.js";

const ARTICLE = `
  <h1>Virtual private clouds</h1>
  <p>A VPC is   your own   network.</p>
  <p>It lives in one region.</p>
`;

const PAGE_A = `<!doctype html><html><head><title>A</title><style>p{}</style>
<script>track()</script></head><body>
<header><a href="/">Home</a></header>
<nav><ul><li>Docs</li><li>Blog</li></ul></nav>
<div role="banner">Sale today!</div>
<main>${ARTICLE}</main>
<aside>Related: subnets</aside>
<footer>© 2026 Example</footer>
<script>more()</script>
</body></html>`;

const PAGE_B = `<html><body>
<div role="navigation">Totally different menu</div>
<div hidden>secret</div>
<div aria-hidden="true">icons</div>
<form><input name="q"></form>
<noscript>enable js</noscript>
<main>${ARTICLE}</main>
<div role="contentinfo">Footer 2025</div>
<iframe src="ad"></iframe>
<svg><text>logo</text></svg>
</body></html>`;

describe("source normalization", () => {
  it("is version 1", () => {
    expect(SOURCE_NORMALIZATION_VERSION).toBe(1);
  });

  it("the same page with different chrome gives the same hash", async () => {
    expect(htmlToText(PAGE_A)).toBe(htmlToText(PAGE_B));
    expect(await hashSourceText(htmlToText(PAGE_A))).toBe(await hashSourceText(htmlToText(PAGE_B)));
    expect(htmlToText(PAGE_A)).not.toMatch(/Home|Docs|Sale|Related|2026|track|secret|icons/);
  });

  it("prefers <main>, then <article>, then <body>", () => {
    expect(htmlToText("<body><p>outside</p><main><p>inside</p></main></body>").trim()).toBe(
      "inside",
    );
    expect(htmlToText("<body><p>outside</p><article><p>art</p></article></body>").trim()).toBe(
      "art",
    );
    expect(htmlToText("<body><p>only body</p></body>").trim()).toBe("only body");
    expect(htmlToText("plain").trim()).toBe("plain");
  });

  it("CRLF and LF give the same hash", async () => {
    expect(await hashSourceText("a\r\nb\r\n")).toBe(await hashSourceText("a\nb\n"));
  });

  it("collapses whitespace in lines and blank-line runs", () => {
    expect(normalizeSourceText("\n\n  a   b\t c  \n\n\n\nd\n\n")).toBe("a b c\n\nd\n");
  });

  it("a content change changes the hash", async () => {
    expect(await hashSourceText("a b")).not.toBe(await hashSourceText("a c"));
  });

  it("normalizes Unicode and strips a BOM", async () => {
    expect(await hashSourceText("\uFEFFcafe\u0301")).toBe(await hashSourceText("café"));
  });
});
