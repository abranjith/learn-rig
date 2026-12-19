import type { Meta, StoryObj } from "@storybook/react-vite";
import { FollowUpQuestion } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const OPTIONS = [
  { id: "a", content: "A security group" },
  { id: "b", content: "A route table entry" },
  { id: "c", content: "A network ACL" },
];

const meta = {
  title: "Patterns/FollowUpQuestion",
  component: FollowUpQuestion,
  args: {
    id: "q1",
    prompt: "What sends a subnet's traffic to the internet gateway?",
    options: OPTIONS,
    multiple: false,
    status: "unanswered",
    onSubmit: () => {},
    onReportIssue: () => {},
  },
} satisfies Meta<typeof FollowUpQuestion>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Multiple: Story = {
  args: { multiple: true, selected: ["b"], prompt: "Which are stateful? (pick all)" },
};
export const Correct: Story = {
  args: {
    status: "correct",
    selected: ["b"],
    correctIds: ["b"],
    xpAwarded: 10,
    explanation: "Routes decide where packets go; filters only allow or deny them.",
  },
};
export const Incorrect: Story = {
  args: {
    status: "incorrect",
    selected: ["a"],
    correctIds: ["b"],
    explanation: "Security groups filter traffic; they do not route it.",
  },
};
export const Practice: Story = { args: { status: "correct", selected: ["b"], practice: true } };
export const Flagged: Story = { args: { status: "flagged" } };
export const Themes = themesStory(() => (
  <FollowUpQuestion
    id="q2"
    prompt="Which ending marks 'we' in the present tense?"
    options={[
      { id: "a", content: "-o" },
      { id: "b", content: "-amos" },
    ]}
    multiple={false}
    status="incorrect"
    selected={["a"]}
    correctIds={["b"]}
    explanation="-o is 'I'; -amos is 'we'."
    onSubmit={() => {}}
    onReportIssue={() => {}}
  />
));
