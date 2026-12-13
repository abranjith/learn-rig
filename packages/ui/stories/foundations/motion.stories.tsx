import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button, Text, useThemeTokens } from "../../src/index.ts";

/** Shows the current motion tokens; with calm mode on they are all 0 and nothing moves. */
function Motion() {
  const tokens = useThemeTokens();
  const [moved, setMoved] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <Text data-testid="durations" className="font-mono">
        fast {tokens.motion.fast}ms · base {tokens.motion.base}ms · slow {tokens.motion.slow}ms
        {tokens.calm ? " (calm)" : ""}
      </Text>
      <div className="flex items-center gap-4">
        <Button onClick={() => setMoved((value) => !value)}>Move</Button>
        <span
          aria-hidden="true"
          className={`block size-8 rounded-md bg-accent transition-transform motion-slow ${moved ? "translate-x-40" : ""}`}
        />
      </div>
      <div className="flex gap-4">
        <span className="block size-8 animate-pop rounded-full bg-xp" aria-hidden="true" />
        <span
          className="block h-8 w-24 animate-sheen rounded-md bg-[linear-gradient(90deg,var(--lr-tier-foil),var(--lr-tier-foil-2),var(--lr-tier-foil))] bg-[length:200%_100%]"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

const meta = { title: "Foundations/Motion", component: Motion } satisfies Meta<typeof Motion>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Calm: StoryObj<typeof meta> = { globals: { calm: "on" } };
