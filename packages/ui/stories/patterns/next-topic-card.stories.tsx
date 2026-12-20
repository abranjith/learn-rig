import type { Meta, StoryObj } from "@storybook/react-vite";
import { NextTopicCard } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const meta = {
  title: "Patterns/NextTopicCard",
  component: NextTopicCard,
  args: { eyebrow: "Next topic", title: "Breathing rhythm", href: "#next" },
} satisfies Meta<typeof NextTopicCard>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const EndOfCourse: Story = {
  args: { eyebrow: "You've reached the end", title: "Back to the course map" },
};
export const AsChild: Story = {
  render: () => (
    <NextTopicCard asChild eyebrow="Next topic" title="Present tense endings">
      <a href="#child">Present tense endings</a>
    </NextTopicCard>
  ),
};
export const Themes = themesStory(() => (
  <NextTopicCard eyebrow="Next topic" title="Breathing rhythm" href="#next" />
));
