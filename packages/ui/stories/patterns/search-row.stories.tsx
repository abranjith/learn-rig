import type { Meta, StoryObj } from "@storybook/react-vite";
import { SearchRow } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <ul className="w-[560px] max-w-full space-y-1">
      <li>
        <SearchRow
          active
          tile={{ text: "Go", tone: "mint" }}
          title={{ text: "Switch to Graphite", highlights: [[10, 14]] }}
          detail={{ text: "Use the dark theme.", highlights: [] }}
          where="Action"
        />
      </li>
      <li>
        <SearchRow
          tile={{ text: "Le", tone: "yellow" }}
          title={{ text: "Topic with a long title that runs out of room", highlights: [[0, 5]] }}
          detail={{
            text: "A snippet line that is long enough to be cut off with an ellipsis at the end",
            highlights: [[2, 9]],
          }}
          where="Sample course"
        />
      </li>
      <li>
        <SearchRow
          tile={{ text: "Aa", tone: "lilac" }}
          title={{ text: "Chapter", highlights: [] }}
          detail={{ text: "A group of related topics.", highlights: [] }}
          where="Word"
        />
      </li>
    </ul>
  );
}

const meta = { title: "Patterns/SearchRow", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
