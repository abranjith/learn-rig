import type { Meta, StoryObj } from "@storybook/react-vite";
import { Scoreboard } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const meta = {
  title: "Patterns/Scoreboard",
  component: Scoreboard,
  args: {
    label: "Scores",
    items: [
      { id: "best", label: "Your best", value: "4 of 5" },
      { id: "last", label: "Last time", value: "3 of 5" },
      { id: "round", label: "This round", value: "2 of 2" },
    ],
  },
} satisfies Meta<typeof Scoreboard>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const FirstRound: Story = {
  args: {
    items: [
      { id: "best", label: "Your best", value: "None yet" },
      { id: "last", label: "Last time", value: "None yet" },
      { id: "round", label: "This round", value: "0 of 0" },
    ],
  },
};
export const NewBest: Story = {
  args: {
    items: [
      { id: "best", label: "Your best", value: "4 of 5" },
      { id: "last", label: "Last time", value: "3 of 5" },
      { id: "round", label: "This round", value: "5 of 5", emphasis: "new-best" },
    ],
  },
};
export const Themes = themesStory(() => (
  <Scoreboard
    label="Scores"
    items={[
      { id: "best", label: "Your best", value: "4 of 5" },
      { id: "last", label: "Last time", value: "3 of 5" },
      { id: "round", label: "This round", value: "5 of 5", emphasis: "new-best" },
    ]}
  />
));
