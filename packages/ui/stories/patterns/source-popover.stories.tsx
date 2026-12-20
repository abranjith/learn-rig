import type { Meta, StoryObj } from "@storybook/react-vite";
import { type NumberedSourceEntry, SourceList, SourcePopover } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const ONE: NumberedSourceEntry[] = [
  {
    number: 2,
    entry: {
      id: "stroke-guide",
      kind: "web",
      title: "swimming.example.org/front-crawl/breathing",
      href: "https://swimming.example.org/front-crawl/breathing",
      location: "Breathing",
      fetchedAt: "2026-12-10T00:00:00Z",
    },
  },
];
const SEVERAL: NumberedSourceEntry[] = [
  ...ONE,
  {
    number: 3,
    entry: {
      id: "coach-notes",
      kind: "local",
      title: "coach-notes.md",
      location: "Week 2",
      fetchedAt: "2026-12-11T00:00:00Z",
    },
  },
  {
    number: 5,
    entry: {
      id: "long",
      kind: "web",
      title:
        "example.org/a/very/long/path/that/keeps/going/without/any/spaces/so/it/must/wrap/inside/the/card",
      href: "https://example.org/a/very/long/path/that/keeps/going/without/any/spaces/so/it/must/wrap/inside/the/card",
      fetchedAt: "2026-12-12T00:00:00Z",
    },
  },
];

const meta = {
  title: "Patterns/SourcePopover",
  component: SourcePopover,
  args: { stepNumber: 1, sources: ONE, onShowAll: () => {} },
  decorators: [
    (Story) => (
      <div className="flex min-h-80 justify-end p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SourcePopover>;
export default meta;

type Story = StoryObj<typeof meta>;
export const OneSource: Story = {};
export const SeveralSources: Story = { args: { stepNumber: 3, sources: SEVERAL } };
export const Fallback: Story = { args: { sources: SEVERAL, forceFallback: true } };
export const List: Story = {
  render: () => (
    <div className="max-w-md">
      <SourceList sources={SEVERAL} />
    </div>
  ),
};
export const Themes = themesStory(() => (
  <div className="flex max-w-md flex-col gap-4">
    <SourcePopover stepNumber={3} sources={SEVERAL} onShowAll={() => {}} />
    <SourceList sources={SEVERAL} />
  </div>
));
