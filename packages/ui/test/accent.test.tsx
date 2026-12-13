import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccentScope,
  contrastRatio,
  getThemeTokens,
  type ResolvedAccent,
  resolveAccent,
  ThemeProvider,
} from "../src/index.ts";
import { fakeMatchMedia, installThemeCss } from "./support/dom-theme.ts";

const root = document.documentElement;
const BLUE = "#1f5fd1";
const PALE_YELLOW = "#f5d90a";
let removeCss: () => void;
let media: ReturnType<typeof fakeMatchMedia>;

beforeEach(() => {
  removeCss = installThemeCss();
  media = fakeMatchMedia();
});

afterEach(() => {
  cleanup();
  removeCss();
  media.restore();
  root.removeAttribute("data-theme");
  root.removeAttribute("data-calm");
});

function tokensFor(theme: "light" | "dark") {
  root.setAttribute("data-theme", theme);
  return getThemeTokens();
}

describe("resolveAccent", () => {
  it("leaves the theme accent when the rig has none", () => {
    expect(resolveAccent(undefined, tokensFor("light"))).toEqual({ applied: false });
  });

  it.each(["red", "#abc", "url(x)", "#12345g", "#1f5fd1aa", " #1f5fd1", ""])(
    "rejects %j as an invalid color",
    (value) => {
      expect(resolveAccent(value, tokensFor("light"))).toEqual({
        applied: false,
        reason: "invalid-color",
      });
    },
  );

  it("applies a mid blue in light with white text, lowercased", () => {
    const result = resolveAccent(BLUE.toUpperCase(), tokensFor("light"));
    expect(result.applied).toBe(true);
    if (result.applied) {
      expect(result.accent).toBe(BLUE);
      expect(result.accentFg).toBe("#ffffff");
      expect(result.accentSubtle).toMatch(/^#[0-9a-f]{6}$/);
      expect(result.ratios["accent/surface"]).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("rejects pale yellow in light (low contrast) and applies it in dark with black text", () => {
    const light = resolveAccent(PALE_YELLOW, tokensFor("light"));
    expect(light.applied).toBe(false);
    expect(light.reason).toBe("low-contrast");
    if (light.reason === "low-contrast") {
      expect(light.failing).toContain("accent/surface");
      expect(light.ratios["accent/surface"]).toBeLessThan(4.5);
    }
    const dark = resolveAccent(PALE_YELLOW, tokensFor("dark"));
    expect(dark.applied).toBe(true);
    if (dark.applied) {
      expect(dark.accentFg).toBe("#000000");
    }
  });

  it("keeps body text readable on the derived tint", () => {
    for (const theme of ["light", "dark"] as const) {
      const tokens = tokensFor(theme);
      const result = resolveAccent(theme === "light" ? BLUE : PALE_YELLOW, tokens);
      if (!result.applied) {
        throw new Error(`expected the accent to apply in ${theme}`);
      }
      expect(contrastRatio(tokens.colors.fg, result.accentSubtle)).toBeGreaterThanOrEqual(4.5);
      expect(result.accentSubtle).not.toBe(tokens.colors.surface);
    }
  });

  it("rejects a mid gray that works nowhere as link text on dark surfaces", () => {
    const result = resolveAccent("#555555", tokensFor("dark"));
    expect(result).toMatchObject({ applied: false, reason: "low-contrast" });
  });
});

describe("AccentScope", () => {
  const style = () => screen.getByTestId("inside").parentElement as HTMLElement;

  it("sets the three accent properties when the accent applies", () => {
    const onResolved = vi.fn<(result: ResolvedAccent) => void>();
    render(
      <ThemeProvider theme="light" calm={false}>
        <AccentScope accent={BLUE} onResolved={onResolved}>
          <span data-testid="inside" />
        </AccentScope>
      </ThemeProvider>,
    );
    expect(style().dataset.accent).toBe("rig");
    expect(style().style.getPropertyValue("--lr-accent")).toBe(BLUE);
    expect(style().style.getPropertyValue("--lr-accent-fg")).toBe("#ffffff");
    expect(style().style.getPropertyValue("--lr-accent-subtle")).toMatch(/^#/);
    expect(style().style.display).toBe("contents");
    expect(onResolved).toHaveBeenCalledTimes(1);
    expect(onResolved.mock.calls[0]?.[0].applied).toBe(true);
  });

  it("sets nothing for an accent that fails, and reports why", () => {
    const onResolved = vi.fn<(result: ResolvedAccent) => void>();
    render(
      <ThemeProvider theme="light" calm={false}>
        <AccentScope accent={PALE_YELLOW} onResolved={onResolved}>
          <span data-testid="inside" />
        </AccentScope>
      </ThemeProvider>,
    );
    expect(style().dataset.accent).toBe("theme");
    expect(style().style.getPropertyValue("--lr-accent")).toBe("");
    expect(onResolved.mock.calls[0]?.[0].reason).toBe("low-contrast");
  });

  it("works without an accent or a callback", () => {
    render(
      <ThemeProvider theme="light" calm={false}>
        <AccentScope accent={undefined}>
          <span data-testid="inside" />
        </AccentScope>
      </ThemeProvider>,
    );
    expect(style().dataset.accent).toBe("theme");
  });

  it("recomputes when the theme changes", async () => {
    const onResolved = vi.fn<(result: ResolvedAccent) => void>();
    const { rerender } = render(
      <ThemeProvider theme="light" calm={false}>
        <AccentScope accent={PALE_YELLOW} onResolved={onResolved}>
          <span data-testid="inside" />
        </AccentScope>
      </ThemeProvider>,
    );
    expect(style().dataset.accent).toBe("theme");
    await act(async () => {
      rerender(
        <ThemeProvider theme="dark" calm={false}>
          <AccentScope accent={PALE_YELLOW} onResolved={onResolved}>
            <span data-testid="inside" />
          </AccentScope>
        </ThemeProvider>,
      );
    });
    await vi.waitFor(() => expect(style().dataset.accent).toBe("rig"));
    expect(style().style.getPropertyValue("--lr-accent-fg")).toBe("#000000");
    expect(onResolved).toHaveBeenCalledTimes(2);
  });

  it("does not report again for the same result on re-render", () => {
    const onResolved = vi.fn();
    const tree = (
      <ThemeProvider theme="light" calm={false}>
        <AccentScope accent={BLUE} onResolved={onResolved}>
          <span data-testid="inside" />
        </AccentScope>
      </ThemeProvider>
    );
    const { rerender } = render(tree);
    rerender(tree);
    expect(onResolved).toHaveBeenCalledTimes(1);
  });
});
