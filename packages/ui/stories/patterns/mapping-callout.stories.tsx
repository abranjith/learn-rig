import type { Meta, StoryObj } from "@storybook/react-vite";
import { Analogy, Bridge, Callout, CitationMarker } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const meta = {
  title: "Patterns/MappingCallout",
  component: Analogy,
  args: {
    familiar: "a post office",
    concept: "message queue",
    rows: [
      { id: "box", familiar: "PO box", concept: "Queue" },
      { id: "letter", familiar: "Letter", concept: "Message" },
      { id: "clerk", familiar: "Clerk sorting mail", concept: "Broker routing" },
    ],
    whereItBreaks: <p>A queue can deliver the same message twice; the post office does not.</p>,
  },
} satisfies Meta<typeof Analogy>;
export default meta;

type Story = StoryObj<typeof meta>;
export const AnalogyTable: Story = {};
export const AnalogyWithFalseFriends: Story = {
  args: {
    falseFriends: [{ term: "Topic", note: "a channel of messages, not a subject line" }],
    onReportIssue: () => undefined,
  },
};
export const BridgeWithSources: Story = {
  render: () => (
    <Bridge
      bridgeLabel="spreadsheets"
      conceptLabel="Relational databases"
      rows={[
        {
          id: "sheet",
          familiar: "Sheet",
          concept: "Table",
          citations: <CitationMarker index={1} sourceIds={["s1"]} />,
        },
        {
          id: "row",
          familiar: "Row",
          concept: "Record",
          citations: <CitationMarker index={2} sourceIds={[]} unsourced />,
        },
      ]}
      whereItBreaks={<p>Joins have no spreadsheet equivalent.</p>}
      onReportIssue={() => undefined}
    />
  ),
};
export const Callouts: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <Callout type="note">Notes add context.</Callout>
      <Callout type="tip">Tips suggest a shortcut.</Callout>
      <Callout type="warning">Warnings flag a common mistake.</Callout>
    </div>
  ),
};
export const Themes = themesStory(() => (
  <div className="flex flex-col gap-3">
    <Callout type="warning">Warnings flag a common mistake.</Callout>
    <Bridge
      bridgeLabel="spreadsheets"
      conceptLabel="Relational databases"
      rows={[
        {
          id: "sheet",
          familiar: "Sheet",
          concept: "Table",
          citations: <CitationMarker index={1} sourceIds={["s1"]} />,
        },
      ]}
      falseFriends={[{ term: "Cell", note: "a column value, not a container" }]}
      whereItBreaks={<p>Joins have no spreadsheet equivalent.</p>}
      onReportIssue={() => undefined}
    />
  </div>
));
