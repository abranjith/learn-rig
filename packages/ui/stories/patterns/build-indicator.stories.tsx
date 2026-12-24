import type { Meta, StoryObj } from "@storybook/react-vite";
import { BuildIndicator, type BuildIndicatorProps } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const RUNNING = {
  state: "running",
  text: "83 of 214",
  label: "Building Freestyle swimming: 83 of 214 lessons",
  value: 83 / 214,
  href: "#course",
} as const;
const ALL: readonly BuildIndicatorProps[] = [
  RUNNING,
  {
    state: "waiting",
    text: "Waiting",
    label: "Freestyle swimming is waiting to continue",
    href: "#course",
  },
  { state: "paused", text: "Paused", label: "Freestyle swimming is paused", href: "#course" },
  { state: "several", text: "2 builds", label: "2 builds. Open Activity.", href: "#activity" },
];

const meta = {
  title: "Patterns/BuildIndicator",
  component: BuildIndicator,
  args: RUNNING,
  decorators: [
    (Story) => (
      <div className="@container w-3xl max-w-full">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof BuildIndicator>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Running: Story = {};
export const Waiting: Story = { args: { ...ALL[1] } };
export const Paused: Story = { args: { ...ALL[2] } };
export const Several: Story = { args: { ...ALL[3] } };
export const Narrow: Story = {
  decorators: [
    (Story) => (
      <div className="@container w-40">
        <Story />
      </div>
    ),
  ],
};
export const Themes = themesStory(() => (
  <div className="@container flex w-3xl max-w-full flex-wrap gap-3">
    {ALL.map((props) => (
      <BuildIndicator key={props.state} {...props} />
    ))}
  </div>
));
