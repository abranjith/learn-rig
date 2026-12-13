import type { Meta, StoryObj } from "@storybook/react-vite";
import { HunchPrompt } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const meta = {
  title: "Patterns/HunchPrompt",
  component: HunchPrompt,
  args: {
    prompt: (
      <p>If a subnet has no route to the internet gateway, can its instances reach the web?</p>
    ),
    reveal: <p>No: without a route, traffic has nowhere to go, even with a public address.</p>,
  },
} satisfies Meta<typeof HunchPrompt>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Revealed: Story = { args: { defaultRevealed: true } };
export const Themes = themesStory(() => (
  <HunchPrompt
    prompt={<p>Which verb ending do you expect for "we speak" in the present tense?</p>}
    reveal={<p>-amos: hablamos.</p>}
    defaultRevealed
  />
));
