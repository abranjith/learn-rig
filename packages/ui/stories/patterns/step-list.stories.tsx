import type { Meta, StoryObj } from "@storybook/react-vite";
import { StepList, type StepListItem } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const steps: readonly StepListItem[] = [
  {
    id: "topics",
    label: "Plan the topics",
    state: "done",
    detail: "2m 10s",
    body: <p>Read three pages.</p>,
  },
  {
    id: "sources",
    label: "Find sources for each topic",
    state: "current",
    detail: "2 of 5 chapters",
    open: true,
    body: (
      <StepList
        label="Chapters"
        steps={[
          { id: "water", label: "Water", state: "done", detail: "1m 40s" },
          { id: "leaves", label: "Leaves", state: "current" },
        ]}
      />
    ),
  },
  { id: "own", label: "Match your own sources", state: "waiting" },
];
const ended: readonly StepListItem[] = [
  { id: "a", label: "Water", state: "attention", detail: "3 of 4 lessons", body: <p>One gap.</p> },
  { id: "b", label: "Leaves", state: "failed", body: <p>It didn't pass the checks.</p> },
  { id: "c", label: "Cups", state: "stopped" },
  { id: "d", label: "Storage", state: "skipped" },
];

const meta = {
  title: "Patterns/Step list",
  component: StepList,
  args: { steps, label: "Steps" },
} satisfies Meta<typeof StepList>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Ended: Story = { args: { steps: ended } };
export const Themes = themesStory(() => (
  <div className="space-y-4">
    <StepList steps={steps} label="Steps" />
    <StepList steps={ended} label="Ended steps" />
  </div>
));
