import type { Meta, StoryObj } from "@storybook/react-vite";
import { type DiffFile, DiffView } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const modified: DiffFile = {
  path: "topics/first/overview.md",
  oldPath: null,
  change: "modified",
  binary: false,
  additions: 1,
  deletions: 1,
  truncated: false,
  hunks: [
    {
      header: "@@ -1,2 +1,2 @@",
      oldStart: 1,
      newStart: 1,
      lines: [
        { kind: "context", text: "title: First lesson" },
        { kind: "del", text: "status: draft" },
        { kind: "add", text: "status: reviewed" },
      ],
    },
  ],
};
const files: DiffFile[] = [
  modified,
  {
    ...modified,
    path: "notes.md",
    change: "added",
    deletions: 0,
    hunks: [
      {
        header: "@@ -0,0 +1 @@",
        oldStart: 0,
        newStart: 1,
        lines: [{ kind: "add", text: "Study notes" }],
      },
    ],
  },
  {
    ...modified,
    path: "index.md",
    oldPath: "listing.md",
    change: "renamed",
    additions: 0,
    deletions: 0,
    hunks: [],
  },
  { ...modified, path: "map.png", binary: true, additions: 0, deletions: 0, hunks: [] },
  { ...modified, path: "transcript.md", truncated: true, additions: 4000, hunks: [] },
  {
    ...modified,
    path: "appendix.md",
    hunks: [
      {
        header: "@@ -1,500 +1,500 @@",
        oldStart: 1,
        newStart: 1,
        lines: Array.from({ length: 500 }, (_, index) => ({
          kind: "context",
          text: `Line ${index + 1}`,
        })),
      },
    ],
  },
];

const meta = { title: "Patterns/Diff view", component: DiffView, args: { files } } satisfies Meta<
  typeof DiffView
>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <DiffView files={files} />);
