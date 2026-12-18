import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  COLLECTION_TIERS,
  CodexCard,
  type CodexTier,
  MASTERY_STATES,
  MasteryBadge,
} from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const TIERS: readonly CodexTier[] = ["none", ...COLLECTION_TIERS];

const meta = {
  title: "Patterns/Mastery",
  component: CodexCard,
  args: {
    title: "Message queues",
    summary: "Hold messages until a consumer is ready.",
    tier: "gold",
    mastery: "retained",
    revealed: true,
  },
} satisfies Meta<typeof CodexCard>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Card: Story = {};
export const Openable: Story = { args: { onOpen: () => undefined } };
export const Fogged: Story = { args: { revealed: false } };
export const AllTiers: Story = {
  render: () => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {TIERS.map((tier) => (
        <CodexCard key={tier} title="Message queues" tier={tier} mastery="checked" revealed />
      ))}
      <CodexCard title="Hidden" tier="gold" mastery="unseen" revealed={false} />
    </div>
  ),
};
export const MasteryStates: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4">
      {MASTERY_STATES.map((state) => (
        <MasteryBadge key={state} state={state} />
      ))}
    </div>
  ),
};
export const Themes = themesStory(() => (
  <div className="flex flex-col gap-3">
    <div className="flex flex-wrap gap-4">
      {MASTERY_STATES.map((state) => (
        <MasteryBadge key={state} state={state} />
      ))}
    </div>
    <div className="grid grid-cols-2 gap-3">
      {TIERS.map((tier) => (
        <CodexCard
          key={tier}
          title="Message queues"
          tier={tier}
          mastery="applied"
          revealed
          onOpen={() => undefined}
        />
      ))}
      <CodexCard title="Hidden" tier="gold" mastery="unseen" revealed={false} />
    </div>
  </div>
));
export const Upgraded: Story = { args: { upgraded: true } };
