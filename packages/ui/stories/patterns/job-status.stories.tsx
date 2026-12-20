import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, JOB_STATUS_STYLE, type JobRunStatus, JobStatus } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const STATUSES = Object.keys(JOB_STATUS_STYLE) as JobRunStatus[];
const START = new Date("2026-05-01T10:00:00Z");
const NOW = new Date("2026-05-01T10:03:05Z");

const meta = {
  title: "Patterns/JobStatus",
  component: JobStatus,
  args: {
    op: "Write the next part",
    status: "running",
    progress: { done: 3, total: 7 },
    startedAt: START,
    now: NOW,
    locale: "en-US",
  },
} satisfies Meta<typeof JobStatus>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Running: Story = {};
export const PendingDecision: Story = {
  args: {
    status: "succeeded",
    endedAt: new Date("2026-05-01T10:02:00Z"),
    decision: "pending",
    message: "4 files changed",
    actions: (
      <>
        <Button size="sm">Keep</Button>
        <Button size="sm" variant="outline">
          Undo
        </Button>
      </>
    ),
  },
};
export const AllStatuses: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {STATUSES.map((status) => (
        <JobStatus
          key={status}
          op="Write the next part"
          status={status}
          startedAt={START}
          now={NOW}
        />
      ))}
    </div>
  ),
};
export const Decisions: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {(["pending", "kept", "reverted"] as const).map((decision) => (
        <JobStatus key={decision} op="Write the next part" status="succeeded" decision={decision} />
      ))}
    </div>
  ),
};
export const Themes = themesStory(() => (
  <div className="flex flex-col gap-3">
    {STATUSES.map((status) => (
      <JobStatus
        key={status}
        op="Write the next part"
        status={status}
        progress={{ done: 3, total: 7 }}
        startedAt={START}
        now={NOW}
        decision={status === "succeeded" ? "pending" : undefined}
      />
    ))}
  </div>
));
