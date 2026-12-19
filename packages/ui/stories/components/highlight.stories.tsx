import type { Meta, StoryObj } from "@storybook/react-vite";
import { Heading, HIGHLIGHT_TONES, Highlight } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <Heading level={2}>
      {HIGHLIGHT_TONES.map((tone) => (
        <span key={tone}>
          <Highlight tone={tone}>{tone}</Highlight>{" "}
        </span>
      ))}
    </Heading>
  );
}
const meta = { title: "Components/Highlight", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
