import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyThemeAttributes,
  COLOR_TOKEN_NAMES,
  flowTheme,
  getThemeTokens,
  isThemePreference,
  mermaidThemeVariables,
  PREFERS_DARK_QUERY,
  REDUCED_MOTION_QUERY,
  resolveThemePreference,
  subscribeThemeTokens,
  THEME_PREFERENCES,
  ThemeProvider,
  type ThemeTokens,
  ThemeTokensError,
  useTheme,
  useThemeTokens,
  xtermTheme,
} from "../src/index.ts";
import { parseDuration, parseLength, themeSignature } from "../src/theme/runtime.ts";
import { fakeMatchMedia, installThemeCss } from "./support/dom-theme.ts";

const root = document.documentElement;
let removeCss: () => void = () => {};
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
  root.removeAttribute("style");
});

describe("theme preference", () => {
  it.each([
    ["system", true, "dark"],
    ["system", false, "light"],
    ["light", true, "light"],
    ["dark", false, "dark"],
    ["sepia", true, "dark"],
    [undefined, false, "light"],
    [42, true, "dark"],
  ] as const)("%s with prefersDark=%s resolves to %s", (preference, prefersDark, expected) => {
    expect(resolveThemePreference(preference, prefersDark)).toBe(expected);
  });

  it("lists system first and validates preferences", () => {
    expect(THEME_PREFERENCES).toEqual(["system", "light", "dark"]);
    expect(isThemePreference("dark")).toBe(true);
    expect(isThemePreference("sepia")).toBe(false);
    expect(isThemePreference(null)).toBe(false);
  });
});

describe("applyThemeAttributes", () => {
  it("sets the resolved theme and calm mode, and returns the theme", () => {
    expect(applyThemeAttributes(root, { theme: "system", calm: true }, true)).toBe("dark");
    expect(root.getAttribute("data-theme")).toBe("dark");
    expect(root.getAttribute("data-calm")).toBe("true");
  });

  it("removes calm mode and is idempotent", () => {
    applyThemeAttributes(root, { theme: "light", calm: true }, false);
    const observed: string[] = [];
    const observer = new MutationObserver((records) =>
      observed.push(...records.map((record) => record.attributeName ?? "")),
    );
    observer.observe(root, { attributes: true });
    applyThemeAttributes(root, { theme: "light", calm: true }, false);
    applyThemeAttributes(root, { theme: "light", calm: false }, false);
    applyThemeAttributes(root, { theme: "light", calm: false }, false);
    observed.push(...observer.takeRecords().map((record) => record.attributeName ?? ""));
    observer.disconnect();
    expect(observed).toEqual(["data-calm"]);
    expect(root.hasAttribute("data-calm")).toBe(false);
  });

  it("touches no other attribute", () => {
    root.setAttribute("lang", "en");
    applyThemeAttributes(root, { theme: "dark", calm: false }, false);
    expect(root.getAttribute("lang")).toBe("en");
  });
});

describe("getThemeTokens", () => {
  it("returns every color token as lowercase hex, plus fonts, radius and motion", () => {
    const tokens = getThemeTokens();
    expect(Object.keys(tokens.colors).sort()).toEqual([...COLOR_TOKEN_NAMES].sort());
    for (const value of Object.values(tokens.colors)) {
      expect(value).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
    }
    expect(tokens.colors.surface).toBe("#ffffff");
    expect(tokens.colors.overlay).toBe("#0b0d1280");
    expect(tokens.fonts.sans).toContain("Inter Variable");
    expect(tokens.fonts.mono).toContain("JetBrains Mono Variable");
    expect(tokens.radius).toBe(14);
    expect(tokens.motion).toEqual({ fast: 120, base: 200, slow: 320 });
    expect(tokens).toMatchObject({
      themeId: "light",
      colorScheme: "light",
      calm: false,
      reducedMotion: false,
    });
  });

  it("follows data-theme and calm mode", () => {
    root.setAttribute("data-theme", "dark");
    root.setAttribute("data-calm", "true");
    const tokens = getThemeTokens();
    expect(tokens.themeId).toBe("dark");
    expect(tokens.colorScheme).toBe("dark");
    expect(tokens.colors.surface).toBe("#232326");
    expect(tokens.calm).toBe(true);
    expect(tokens.motion).toEqual({ fast: 0, base: 0, slow: 0 });
  });

  it("reads a subtree's own theme", () => {
    root.setAttribute("data-theme", "light");
    const panel = document.createElement("div");
    panel.setAttribute("data-theme", "dark");
    const inner = document.createElement("span");
    panel.append(inner);
    document.body.append(panel);
    expect(getThemeTokens(inner).colors.bg).toBe("#18181a");
    panel.remove();
  });

  it("normalizes rgb() and uppercase hex values", () => {
    root.style.setProperty("--lr-fg", "rgb(255, 0, 0)");
    root.style.setProperty("--lr-bg", "#ABCDEF");
    const tokens = getThemeTokens();
    expect(tokens.colors.fg).toBe("#ff0000");
    expect(tokens.colors.bg).toBe("#abcdef");
  });

  it("reports reduced motion from the media query", () => {
    media.restore();
    media = fakeMatchMedia({ [REDUCED_MOTION_QUERY]: true });
    expect(getThemeTokens().reducedMotion).toBe(true);
  });

  it("throws ThemeTokensError naming missing and invalid tokens", () => {
    removeCss();
    removeCss = () => {};
    root.style.setProperty("--lr-fg", "nonsense");
    try {
      getThemeTokens();
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ThemeTokensError);
      const missing = (error as ThemeTokensError).missing;
      expect(missing).toContain("--lr-fg");
      expect(missing).toContain("--lr-surface");
      expect(missing).toContain("--lr-font-sans");
      expect(missing).toContain("--lr-radius");
      expect(missing).toContain("--lr-duration-base");
      expect((error as Error).message).toMatch(/styles\.css/);
    }
  });
});

describe("duration and length parsing", () => {
  it.each([
    ["120ms", 120],
    ["0.2s", 200],
    ["0s", 0],
    ["0ms", 0],
    ["0", 0],
    [" 1.5s ", 1500],
    ["fast", undefined],
    ["12", undefined],
    ["", undefined],
  ])("parseDuration(%j) = %s", (value, expected) => {
    expect(parseDuration(value)).toBe(expected);
  });

  it.each([
    ["8px", 16, 8],
    ["0.5rem", 16, 8],
    ["0.5rem", 20, 10],
    ["1em", 18, 18],
    ["0", 16, 0],
    ["calc(1px + 1px)", 16, undefined],
    ["4", 16, undefined],
  ])("parseLength(%j, %s) = %s", (value, base, expected) => {
    expect(parseLength(value, base)).toBe(expected);
  });
});

describe("subscribeThemeTokens", () => {
  it("fires on a data-theme change and stops after unsubscribe", async () => {
    const listener = vi.fn<(tokens: ThemeTokens) => void>();
    const unsubscribe = subscribeThemeTokens(listener);
    root.setAttribute("data-theme", "dark");
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    expect(listener.mock.calls[0]?.[0].themeId).toBe("dark");
    unsubscribe();
    root.setAttribute("data-theme", "light");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("fires on an ancestor's calm change and on media changes", async () => {
    const child = document.createElement("div");
    document.body.append(child);
    const listener = vi.fn<(tokens: ThemeTokens) => void>();
    const unsubscribe = subscribeThemeTokens(listener, child);
    root.setAttribute("data-calm", "true");
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    expect(listener.mock.calls[0]?.[0].calm).toBe(true);
    media.query(REDUCED_MOTION_QUERY).set(true);
    media.query(PREFERS_DARK_QUERY).set(true);
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
    expect(media.query(REDUCED_MOTION_QUERY).listeners).toBe(0);
    child.remove();
  });

  it("ignores other attributes", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeThemeTokens(listener);
    root.setAttribute("lang", "en");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("changes the signature exactly when inputs change", () => {
    const before = themeSignature();
    root.setAttribute("lang", "fr");
    expect(themeSignature()).toBe(before);
    root.setAttribute("data-theme", "dark");
    expect(themeSignature()).not.toBe(before);
  });
});

function Probe() {
  const theme = useTheme();
  const tokens = useThemeTokens();
  return (
    <p data-testid="probe">
      {theme.preference}/{theme.resolved}/{String(theme.calm)}/{tokens.colors.bg}/
      {tokens.motion.base}
    </p>
  );
}

describe("ThemeProvider", () => {
  it("sets the attributes on mount and exposes the state and tokens", () => {
    render(
      <ThemeProvider theme="dark" calm>
        <Probe />
      </ThemeProvider>,
    );
    expect(root.getAttribute("data-theme")).toBe("dark");
    expect(root.getAttribute("data-calm")).toBe("true");
    expect(screen.getByTestId("probe").textContent).toBe("dark/dark/true/#18181a/0");
  });

  it("follows the operating system while the preference is system", async () => {
    render(
      <ThemeProvider theme="system" calm={false}>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("probe").textContent).toBe("system/light/false/#ecebe7/200");
    await act(async () => {
      media.query(PREFERS_DARK_QUERY).set(true);
    });
    expect(root.getAttribute("data-theme")).toBe("dark");
    await vi.waitFor(() =>
      expect(screen.getByTestId("probe").textContent).toBe("system/dark/false/#18181a/200"),
    );
  });

  it("re-applies when props change and stops listening for an explicit theme", () => {
    // The provider alone (useThemeTokens adds its own listeners).
    const { rerender } = render(<ThemeProvider theme="system" calm={false} />);
    expect(media.query(PREFERS_DARK_QUERY).listeners).toBe(1);
    rerender(<ThemeProvider theme="light" calm />);
    expect(root.getAttribute("data-calm")).toBe("true");
    expect(media.query(PREFERS_DARK_QUERY).listeners).toBe(0);
    media.query(PREFERS_DARK_QUERY).set(true);
    expect(root.getAttribute("data-theme")).toBe("light");
  });

  it("useTheme outside a provider throws", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow(/ThemeProvider/);
    spy.mockRestore();
  });
});

describe("widget adapters", () => {
  const tokens = (): ThemeTokens => getThemeTokens();

  it("maps xterm colors from the terminal tokens", () => {
    const theme = xtermTheme(tokens());
    expect(Object.keys(theme)).toHaveLength(21);
    expect(theme.background).toBe(tokens().colors["term-bg"]);
    expect(theme.brightCyan).toBe(tokens().colors["term-bright-cyan"]);
    for (const value of Object.values(theme)) {
      expect(value).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("gives Mermaid the base theme with token colors and dark mode", () => {
    root.setAttribute("data-theme", "dark");
    const config = mermaidThemeVariables(tokens());
    expect(config.theme).toBe("base");
    expect(config.themeVariables.darkMode).toBe(true);
    expect(config.themeVariables.primaryTextColor).toBe("#ecebe7");
    expect(Object.values(config.themeVariables)).not.toContain(undefined);
  });

  it("gives React Flow its colors, including every mastery state", () => {
    const theme = flowTheme(tokens());
    expect(theme.colorMode).toBe("light");
    expect(Object.keys(theme.mastery)).toEqual([
      "unseen",
      "studied",
      "checked",
      "retained",
      "applied",
    ]);
    expect(JSON.stringify(theme)).not.toContain("undefined");
    expect(theme.minimap.mask).toBe("#0b0d1280");
  });

  it("is stable for a fixed theme (snapshot)", () => {
    expect({
      mermaid: mermaidThemeVariables(tokens()),
      flow: flowTheme(tokens()),
    }).toMatchSnapshot();
  });
});
