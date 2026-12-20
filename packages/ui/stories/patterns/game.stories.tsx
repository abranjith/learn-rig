import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import {
  Button,
  ComboMeter,
  type Quest,
  QuestList,
  StreakBadge,
  XpCounter,
} from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const QUESTS: readonly Quest[] = [
  { id: "q1", title: "Answer 5 follow-ups", progress: 3, target: 5, done: false, xp: 20 },
  { id: "q2", title: "Finish a lesson", progress: 1, target: 1, done: true, xp: 50 },
  { id: "q3", title: "Review 10 cards", progress: 0, target: 10, done: false, xp: 30 },
];

const meta = {
  title: "Patterns/Game",
  component: QuestList,
  args: { quests: QUESTS },
} satisfies Meta<typeof QuestList>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Quests: Story = {};
export const NoQuests: Story = { args: { quests: [] } };
export const Xp: Story = { render: () => <XpCounter value={12345} delta={25} locale="en-US" /> };
export const Streak: Story = { render: () => <StreakBadge days={12} freezes={1} /> };
export const StreakAtRisk: Story = { render: () => <StreakBadge days={3} freezes={0} atRisk /> };

function ComboPlayground() {
  const [hits, setHits] = useState(0);
  return (
    <div className="flex items-center gap-4">
      <ComboMeter multiplier={1 + Math.floor(hits / 2)} hits={hits} />
      <Button size="sm" onClick={() => setHits((count) => count + 1)}>
        Hit
      </Button>
      <Button size="sm" variant="outline" onClick={() => setHits(0)}>
        Miss
      </Button>
    </div>
  );
}

export const Combo: Story = { render: () => <ComboPlayground /> };
export const Themes = themesStory(() => (
  <div className="flex flex-col gap-3">
    <XpCounter value={12345} delta={25} locale="en-US" />
    <StreakBadge days={12} freezes={1} atRisk />
    <ComboMeter multiplier={2} hits={4} />
    <QuestList quests={QUESTS} />
  </div>
));
function Completion() {
  const [done, setDone] = useState(false);
  return (
    <>
      <QuestList quests={QUESTS.map((q) => ({ ...q, done: q.done || done }))} />
      <Button onClick={() => setDone(!done)}>{done ? "Reset" : "Complete"}</Button>
    </>
  );
}
export const QuestCompletion: Story = { render: () => <Completion /> };
