import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { type Beat, type BeatMode, BeatStepper, IconButton } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const BEATS: Beat[] = [
  { id: "b1", content: <p>Breathe out slowly underwater, through the nose.</p> },
  { id: "b2", content: <p>Turn the head with the body roll, not before it.</p> },
  { id: "b3", content: <p>Breathe in quickly in the pocket of air beside the bow wave.</p> },
];

function Demo({ initialMode = "step" }: { readonly initialMode?: BeatMode }) {
  const [mode, setMode] = useState<BeatMode>(initialMode);
  const [done, setDone] = useState(false);
  return (
    <div className="flex max-w-xl flex-col gap-3">
      <BeatStepper
        beats={BEATS}
        mode={mode}
        onModeChange={setMode}
        onComplete={() => setDone(true)}
      />
      {done ? <p role="status">Follow-up questions next.</p> : null}
    </div>
  );
}

const meta = { title: "Patterns/BeatStepper", component: Demo } satisfies Meta<typeof Demo>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const ScrollMode: Story = { args: { initialMode: "scroll" } };
/** The lesson page: mode chosen in Settings, so no toggle, and quiet icons on each card. */
export const WithActions: Story = {
  render: () => (
    <div className="max-w-xl">
      <BeatStepper
        mode="scroll"
        beats={BEATS.map((beat, index) => ({
          ...beat,
          actions: (
            <IconButton icon="flag" size="sm" label={`Report a problem with step ${index + 1}`} />
          ),
        }))}
      />
    </div>
  ),
};
export const Themes = themesStory(() => <Demo />);
