import type { Meta, StoryObj } from "@storybook/react-vite";
import { MentorMessage } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const meta = {
  title: "Patterns/MentorMessage",
  component: MentorMessage,
  args: {
    name: "Ada",
    caption: "Round 1 feedback",
    children: "A clear layout. Tell me more about how the servers get updates.",
  },
} satisfies Meta<typeof MentorMessage>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Short: Story = {};
export const Long: Story = {
  args: {
    children:
      "You kept the application and database tiers private and spread every tier across two zones, which is exactly what a payments API needs. The one thing I could not find is how the private servers reach the internet for updates: without a deliberate path they either cannot patch, or someone opens a hole later under pressure. Walk me through the route a package download takes from an application server.",
  },
};
export const Paragraphs: Story = {
  args: {
    caption: undefined,
    children:
      "Good start.\n\nYour isolation is solid: only the load balancer is public.\n\nTwo questions follow. Answer them in your own words.",
  },
};
export const Themes = themesStory(() => (
  <MentorMessage name="Ada" caption="Round 2 feedback">
    {"That closes the gap.\n\nThe NAT gateway per zone keeps updates working when a zone fails."}
  </MentorMessage>
));
