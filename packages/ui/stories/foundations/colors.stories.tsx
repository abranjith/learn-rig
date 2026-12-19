import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import {
  COLOR_TOKENS,
  contrastRatio,
  getThemeTokens,
  Heading,
  Text,
  type ThemeTokens,
  tokenVar,
} from "../../src/index.ts";

/** Every color token as a swatch with its value and contrast against `surface`, read live. */
function Swatches() {
  const [tokens, setTokens] = useState<ThemeTokens | null>(null);
  useEffect(() => {
    setTokens(getThemeTokens());
  }, []);
  const groups = [...new Set(COLOR_TOKENS.map((token) => token.group))];
  return (
    <div className="flex flex-col gap-6" data-testid="color-swatches">
      {/* Read by e2e/ui/theme-runtime.spec.ts: the runtime's view of every token. */}
      <output hidden data-testid="theme-tokens">
        {tokens === null ? "" : JSON.stringify(tokens)}
      </output>
      {groups.map((group) => (
        <section key={group} className="flex flex-col gap-2">
          <Heading level={2} size="lg">
            {group}
          </Heading>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {COLOR_TOKENS.filter((token) => token.group === group).map((token) => {
              const value = tokens?.colors[token.name as keyof ThemeTokens["colors"]];
              const ratio =
                value !== undefined && tokens !== null
                  ? contrastRatio(value, tokens.colors.surface).toFixed(2)
                  : "…";
              return (
                <li
                  key={token.name}
                  className="flex items-center gap-3 rounded-md border bg-surface p-2"
                >
                  <span
                    aria-hidden="true"
                    className="size-10 shrink-0 rounded-md border border-border-strong"
                    style={{ background: `var(${tokenVar(token.name as never)})` }}
                  />
                  <span className="flex flex-col">
                    <Text as="span" size="sm" className="font-medium">
                      {token.name}
                    </Text>
                    <Text as="span" size="sm" tone="muted" className="font-mono">
                      {value ?? "…"} · {ratio}:1 on surface
                    </Text>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

const meta = { title: "Foundations/Colors", component: Swatches } satisfies Meta<typeof Swatches>;
export default meta;

export const Default: StoryObj<typeof meta> = { name: "Paper" };
export const Dark: StoryObj<typeof meta> = { name: "Graphite", globals: { theme: "dark" } };
