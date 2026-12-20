import type { Meta, StoryObj } from "@storybook/react-vite";
import { LessonStepper, type LessonStepperStage } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const STAGES: LessonStepperStage[] = [
  { id: "guess", label: "Quick guess", anchor: "lesson-guess" },
  { id: "learn", label: "Learn · 3 steps", anchor: "lesson-learn" },
  { id: "check", label: "Check yourself", anchor: "lesson-check" },
  { id: "next", label: "Next topic", anchor: "lesson-next" },
];

const meta = {
  title: "Patterns/LessonStepper",
  component: LessonStepper,
  args: { label: "Lesson progress", stages: STAGES, current: "learn", done: ["guess"] },
} satisfies Meta<typeof LessonStepper>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Learning: Story = {};
export const Start: Story = { args: { current: "guess", done: [] } };
export const Checking: Story = { args: { current: "check", done: ["guess", "learn"] } };
export const Finished: Story = { args: { current: "next", done: ["guess", "learn", "check"] } };
export const WithoutGuessOrQuestions: Story = {
  args: { stages: [STAGES[1], STAGES[3]] as LessonStepperStage[], current: "learn", done: [] },
};
export const Narrow: Story = {
  render: (args) => (
    <div className="w-80">
      <LessonStepper {...args} />
    </div>
  ),
};
export const Themes = themesStory(() => (
  <LessonStepper
    label="Lesson progress"
    stages={STAGES}
    current="check"
    done={["guess", "learn"]}
  />
));
