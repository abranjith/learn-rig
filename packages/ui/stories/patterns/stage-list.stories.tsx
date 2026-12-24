import type { Meta, StoryObj } from "@storybook/react-vite";
import { StageList, type StageListItem } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const stages: readonly StageListItem[] = [
  { id: "topics", label: "Plan the topics", state: "done" },
  {
    id: "sources",
    label: "Find sources for each topic",
    state: "current",
    detail: "2 of 5 chapters",
  },
  { id: "own", label: "Match your own sources", state: "waiting" },
];
const attention: readonly StageListItem[] = [
  { id: "topics", label: "Plan the topics", state: "done" },
  {
    id: "sources",
    label: "Find sources for each topic",
    state: "attention",
    detail: "4 of 5 chapters",
  },
  { id: "own", label: "Match your own sources", state: "done" },
];
const stopped: readonly StageListItem[] = [
  { id: "topics", label: "Plan the topics", state: "done" },
  { id: "sources", label: "Find sources for each topic", state: "stopped" },
  { id: "own", label: "Match your own sources", state: "waiting" },
];

const meta = {
  title: "Patterns/Stage list",
  component: StageList,
  args: { stages, label: "Research" },
} satisfies Meta<typeof StageList>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const NeedsAttention: Story = { args: { stages: attention } };
export const Stopped: Story = { args: { stages: stopped } };
export const Themes = themesStory(() => (
  <div className="space-y-4">
    <StageList stages={stages} label="Research" />
    <StageList stages={attention} label="Research that needs attention" />
    <StageList stages={stopped} label="Stopped research" />
  </div>
));
