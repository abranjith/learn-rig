import { describe, expect, it } from "vitest";
import { checkRawStyle, type StyleRules, styleRulesSchema } from "./raw-style.ts";

const rules = (allow: StyleRules["allow"] = []): StyleRules =>
  styleRulesSchema.parse({
    scan: ["apps/web/src/**/*.{ts,tsx,css,html}", "packages/ui/src/**/*.{ts,tsx,css,html}"],
    themeFiles: ["packages/ui/src/themes/**"],
    allow,
  });

const TSX = "apps/web/src/app.tsx";
const CSS = "apps/web/src/app.css";
const check = (text: string, path = TSX, allow: StyleRules["allow"] = []) =>
  checkRawStyle([{ path, text }], rules(allow));

describe("checkRawStyle: palette utilities", () => {
  it.each([
    "bg-blue-500",
    "text-red-600",
    "hover:text-red-600/50",
    "dark:md:border-slate-200",
    "border-t-gray-300",
    "ring-offset-zinc-900",
    "from-emerald-50",
    "text-white",
    "bg-black/40",
    "bg-[#ff0000]",
    "text-[rgb(0,0,0)]",
    "fill-[oklch(0.7_0.1_200)]",
  ])("flags %s", (utility) => {
    const violations = check(`<div className="p-4 ${utility} flex" />`);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.match).toBe(utility);
  });

  it.each([
    "bg-surface",
    "text-fg",
    "text-accent",
    "text-2xl",
    "text-[14px]",
    "bg-[var(--lr-surface)]",
    "border-2",
    "shadow-md",
    "to-transparent",
    "my-bg-blue-500x",
  ])("allows %s", (utility) => {
    expect(check(`<div className="${utility}" />`)).toEqual([]);
  });
});

describe("checkRawStyle: hex colors and color functions", () => {
  it.each([
    [CSS, "a { color: #fff; }"],
    [CSS, ".x {\n  background: #1c1d21cc;\n}"],
    [TSX, 'const style = { color: "#3451b2" };'],
    [TSX, "<div style={{ background: '#abc' }} />"],
    [CSS, "a { color: rgb(0 0 0); }"],
    [TSX, 'const c = "hsl(200 50% 50%)";'],
  ])("flags a raw color in %s", (path, text) => {
    expect(check(text, path)).toHaveLength(1);
  });

  it.each([
    [TSX, '<a href="#add">add</a>'],
    [TSX, '<Link to="#bed" />'],
    [TSX, "<a href={'#face'} />"],
    [CSS, "#add { display: none; }"],
    [CSS, "a:hover #bad {"],
    [TSX, "const issue = 1; // fixed in #123"],
    [TSX, "/* color: #fff */ const a = 1;"],
    [TSX, 'const id = "#1234567";'],
    [TSX, "const total = 1;"],
  ])("does not flag %s: %s", (path, text) => {
    expect(check(text, path)).toEqual([]);
  });

  it("allows raw colors inside theme files", () => {
    expect(check(":root { --x: #fff; }", "packages/ui/src/themes/dark.css")).toEqual([]);
    expect(check('"bg-blue-500"', "packages/ui/src/themes/recipes.ts")).toEqual([]);
  });

  it("checks packages/ui outside its themes", () => {
    expect(check('"bg-blue-500"', "packages/ui/src/components/button.tsx")).toHaveLength(1);
  });

  it("ignores files outside the scanned folders", () => {
    expect(check('"bg-blue-500" #fff', "apps/server/src/index.ts")).toEqual([]);
    expect(check('"bg-blue-500"', "apps/web/test/app.test.tsx")).toEqual([]);
  });
});

describe("checkRawStyle: reporting and allow list", () => {
  it("reports every hit on a line in order, with its line number", () => {
    const violations = check(
      'ok\r\n<p className="bg-blue-500 text-white" style={{ c: "#000" }} />',
    );
    expect(violations.map((violation) => [violation.line, violation.match])).toEqual([
      [2, "bg-blue-500"],
      [2, "text-white"],
      [2, "#000"],
    ]);
  });

  it("does not double-report a hex inside an arbitrary-value utility", () => {
    expect(check('"bg-[#ff0000]"')).toHaveLength(1);
  });

  it("an allow-list entry suppresses exactly its match in its file", () => {
    const allow = [{ file: TSX, match: "#000", reason: "third-party widget needs a literal" }];
    expect(check('const a = "#000"; const b = "#fff";', TSX, allow).map((v) => v.match)).toEqual([
      "#fff",
    ]);
    expect(check('const a = "#000";', "apps/web/src/other.tsx", allow)).toHaveLength(1);
  });

  it("requires a reason for allow-list entries", () => {
    expect(() =>
      styleRulesSchema.parse({ scan: ["**"], allow: [{ file: "a", match: "b", reason: "" }] }),
    ).toThrow();
  });
});

describe("checkRawStyle: raw motion", () => {
  it.each([
    "duration-150",
    "hover:duration-300",
    "delay-75",
    "md:delay-1000",
    "duration-[250ms]",
    "animate-[spin_1s_linear_infinite]",
  ])("flags %s", (utility) => {
    const violations = check(`<div className="p-4 ${utility} flex" />`);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.match).toBe(utility);
    expect(violations[0]?.message).toMatch(/motion token/);
  });

  it.each([
    "motion-base",
    "motion-fast",
    "animate-sheen",
    "animate-spin-token",
    "transition-colors",
    "transition",
    "ease-standard",
  ])("allows %s", (utility) => {
    expect(check(`<div className="${utility}" />`)).toEqual([]);
  });

  it("does not flag words that merely contain duration", () => {
    expect(check("const maxDuration = 3; const delay = 5; const duration = 1;")).toEqual([]);
    expect(check("const label = `${count} duration-ish`;")).toEqual([]);
  });

  it.each([
    "a { transition: opacity 200ms ease; }",
    "a { transition-duration: 0.3s; }",
    "a { animation: spin 1s linear infinite; }",
    "a { animation-delay: 50ms; }",
  ])("flags literal times in CSS: %s", (text) => {
    const violations = check(text, CSS);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toMatch(/Raw motion/);
  });

  it.each([
    "a { transition-duration: var(--lr-duration-base); }",
    "a { --default-transition-duration: var(--lr-duration-base); }",
    "a { animation: lr-sheen calc(var(--lr-duration-slow) * 10) linear infinite; }",
    "a { transition-property: opacity; }",
  ])("allows token-based CSS: %s", (text) => {
    expect(check(text, CSS)).toEqual([]);
  });

  it("does not apply the CSS declaration rule to TSX", () => {
    expect(check('const css = "transition: opacity 200ms";')).toEqual([]);
  });

  it("exempts theme files", () => {
    expect(check("a { transition: opacity 200ms; }", "packages/ui/src/themes/motion.css")).toEqual(
      [],
    );
  });

  it("honors an allow entry", () => {
    const allow = [{ file: TSX, match: "duration-300", reason: "third-party demo" }];
    expect(check('<div className="duration-300" />', TSX, allow)).toEqual([]);
  });
});
