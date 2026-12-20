import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { AccentScope, Badge, Button, type ResolvedAccent, Text } from "../../src/index.ts";

/** Sample rig accents (rig data, as a manifest's `accent` would carry them). */
const PALE_YELLOW = "#f5d90a";
const MID_BLUE = "#1f5fd1";

function AccentDemo({ accent }: { readonly accent: string }) {
  const [result, setResult] = useState<ResolvedAccent | null>(null);
  return (
    <AccentScope accent={accent} onResolved={setResult}>
      <div className="flex flex-col gap-3">
        <Text data-testid="accent-result">
          Course accent {accent}:{" "}
          {result === null ? "…" : result.applied ? "applied" : `not used (${result.reason})`}
        </Text>
        <div className="flex items-center gap-3">
          <Button>Primary action</Button>
          <Badge tone="accent">Accent badge</Badge>
          <a className="text-accent underline" href="#accent">
            A link in the accent color
          </a>
        </div>
      </div>
    </AccentScope>
  );
}

const meta = { title: "Foundations/Accent", component: AccentDemo } satisfies Meta<
  typeof AccentDemo
>;
export default meta;

type Story = StoryObj<typeof meta>;
/** Pale yellow fails contrast on light surfaces: the theme accent stays. */
export const PaleYellowLight: Story = {
  args: { accent: PALE_YELLOW },
  globals: { theme: "light" },
};
/** The same accent passes on dark surfaces and is used. */
export const PaleYellowDark: Story = { args: { accent: PALE_YELLOW }, globals: { theme: "dark" } };
export const MidBlueLight: Story = { args: { accent: MID_BLUE }, globals: { theme: "light" } };
