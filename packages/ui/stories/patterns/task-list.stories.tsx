import type { Meta, StoryObj } from "@storybook/react-vite";
import { TaskProgressList } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const tasks = [
  {
    id: "first",
    label: "node:first",
    state: "succeeded",
    attempt: 1,
    retries: 0,
    commitShort: "19ac1e9",
  },
  { id: "second", label: "node:second", state: "running", attempt: 2, retries: 1 },
  {
    id: "third",
    label: "node:third",
    state: "failed",
    attempt: 3,
    retries: 2,
    detail: "Missing source citation.",
  },
  { id: "fourth", label: "node:fourth", state: "cancelled", attempt: 1, retries: 0 },
  { id: "fifth", label: "node:fifth", state: "skipped", attempt: 0, retries: 0 },
] as const;
const meta = {
  title: "Patterns/Task progress",
  component: TaskProgressList,
  args: { tasks },
} satisfies Meta<typeof TaskProgressList>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <TaskProgressList tasks={tasks} />);
