import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  BUILD_STATE_STYLE,
  type BuildRunState,
  BuildStatus,
  type BuildStatusProps,
  Button,
  Label,
  Switch,
  Text,
} from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const progress = {
  done: 83,
  total: 220,
  text: "Stage 2 of 9 · 83 of 214 lessons · 0 of 6 challenges",
};

function Pause({ id }: { id: string }) {
  return (
    <div className="flex items-center gap-3">
      <Switch id={id} />
      <Label htmlFor={id}>Pause after each stage so I can review it</Label>
    </div>
  );
}

const STATES: Readonly<Record<BuildRunState, BuildStatusProps>> = {
  running: {
    state: "running",
    heading: "Writing your course",
    progress,
    now: (
      <Text size="sm" tone="muted">
        Reading docs.example.org for Breathe to the side (Overview) · 1 more in progress
      </Text>
    ),
    timeLeft: "About 4 to 6 hours until the lessons are written",
    controls: <Pause id="running" />,
    actions: (
      <>
        <Button variant="outline">Stop building</Button>
        <Button variant="ghost">Open task</Button>
      </>
    ),
  },
  waiting: {
    state: "waiting",
    heading: "Waiting to continue",
    progress,
    hint: "Your agent has reached its usage limit. Writing continues by itself at 14:00. Keep learn-rig open.",
    controls: <Pause id="waiting" />,
    actions: (
      <>
        <Button variant="outline">Stop building</Button>
        <Button variant="ghost">Open task</Button>
      </>
    ),
  },
  paused: {
    state: "paused",
    heading: "Paused",
    progress,
    hint: "This stage is ready to read. Continue when you're happy with it.",
    controls: <Pause id="paused" />,
    actions: (
      <>
        <Button>Continue</Button>
        <Button variant="outline">Hide this</Button>
        <Button variant="ghost">Open task</Button>
      </>
    ),
  },
  stopped: {
    state: "stopped",
    heading: "The build stopped",
    progress,
    hint: "Five lessons in a row couldn't be written. Open the task to see why, then continue.",
    problems: {
      title: "2 lessons couldn't be written",
      items: [
        { id: "a", label: "Breathe to the side (Overview)", reason: "It didn't pass the checks." },
        { id: "b", label: "Longer swims (Overview)", reason: "One of its sources is missing." },
      ],
    },
    controls: <Pause id="stopped" />,
    actions: (
      <>
        <Button>Continue</Button>
        <Button variant="ghost">Open task</Button>
      </>
    ),
  },
  finished: {
    state: "finished",
    heading: "Your course is ready, with a few gaps",
    problems: {
      title: "21 lessons couldn't be written",
      items: [
        {
          id: "a",
          label: "Breathe to the side (Overview)",
          reason: "It builds on a lesson that couldn't be written.",
        },
      ],
      more: "And 20 more",
    },
    actions: (
      <>
        <Button>Try these again</Button>
        <Button variant="ghost">Open task</Button>
      </>
    ),
  },
};

const meta = {
  title: "Patterns/BuildStatus",
  component: BuildStatus,
  args: STATES.running,
} satisfies Meta<typeof BuildStatus>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Running: Story = {};
export const Waiting: Story = { args: STATES.waiting };
export const Paused: Story = { args: STATES.paused };
export const Stopped: Story = { args: STATES.stopped };
export const Finished: Story = {
  args: { ...STATES.finished },
  render: (args) => (
    <BuildStatus
      {...args}
      progress={undefined}
      now={undefined}
      timeLeft={undefined}
      controls={undefined}
    />
  ),
};
export const Flashcards: Story = {
  args: { progress: { ...progress, detail: "Flashcards for 12 of 60 topics" } },
};
export const Themes = themesStory(() => (
  <div className="flex flex-col gap-3">
    {(Object.keys(BUILD_STATE_STYLE) as BuildRunState[]).map((state) => (
      <BuildStatus key={state} {...STATES[state]} controls={undefined} />
    ))}
  </div>
));
