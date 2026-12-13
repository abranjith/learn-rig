import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { CitationMarker, type SourceEntry, SourcesPanel } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const SOURCES: readonly SourceEntry[] = [
  {
    id: "w1",
    title: "Official guide: queues",
    kind: "web",
    href: "https://example.com/guide/queues",
    fetchedAt: "2026-03-04T10:00:00Z",
  },
  {
    id: "m1",
    title: "Reference tool entry",
    kind: "mcp",
    location: "docs/search#delivery",
    fetchedAt: "2026-03-05T10:00:00Z",
  },
  {
    id: "l1",
    title: "Course notes",
    kind: "local",
    location: "./notes/week-2.md#L40",
    fetchedAt: "2026-03-06T10:00:00Z",
  },
];

const meta = {
  title: "Patterns/SourcesPanel",
  component: SourcesPanel,
  args: {
    sources: SOURCES,
    highlighted: ["m1"],
    open: true,
    onOpenChange: () => undefined,
    locale: "en-US",
  },
} satisfies Meta<typeof SourcesPanel>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Open: Story = {};
export const Empty: Story = { args: { sources: [] } };

function MarkerAndPanel() {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<readonly string[]>([]);
  return (
    <p className="text-fg">
      Queues can deliver a message more than once.
      <CitationMarker
        index={1}
        sourceIds={["w1", "l1"]}
        onActivate={(ids) => {
          setHighlighted(ids);
          setOpen(true);
        }}
      />
      <SourcesPanel
        sources={SOURCES}
        highlighted={highlighted}
        open={open}
        onOpenChange={setOpen}
        locale="en-US"
      />
    </p>
  );
}

export const FromMarker: Story = { render: () => <MarkerAndPanel /> };
export const Themes = themesStory(() => (
  <p className="text-fg">
    Queues can deliver a message more than once.
    <CitationMarker index={1} sourceIds={["w1"]} />
    <CitationMarker index={2} sourceIds={[]} unsourced />
  </p>
));
