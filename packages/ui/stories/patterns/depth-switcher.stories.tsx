import type { Meta, StoryObj } from "@storybook/react-vite";
import { DepthSwitcher, type DepthSwitcherOption } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const OPTIONS: DepthSwitcherOption[] = [
  { id: "L0", label: "Overview", written: true, current: true },
  { id: "L1", label: "Working knowledge", written: true, current: false },
  { id: "L2", label: "Expert", written: false, current: false },
];

const meta = {
  title: "Patterns/DepthSwitcher",
  component: DepthSwitcher,
  args: {
    label: "Depth",
    options: OPTIONS,
    unwrittenHint: "Not written yet. Course tools can add it.",
    renderLink: (option, props) => <a href={`#${option.id}`} {...props} />,
  },
} satisfies Meta<typeof DepthSwitcher>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Deeper: Story = {
  args: { options: OPTIONS.map((option) => ({ ...option, current: option.id === "L1" })) },
};
export const Themes = themesStory(() => (
  <DepthSwitcher
    label="Depth"
    options={OPTIONS}
    unwrittenHint="Not written yet. Course tools can add it."
    renderLink={(option, props) => <a href={`#${option.id}`} {...props} />}
  />
));
