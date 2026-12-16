import type { Meta, StoryObj } from "@storybook/react-vite";
import { Snippet } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <Snippet
      text="A worked example from the first topic."
      highlights={[
        [9, 16],
        [32, 37],
      ]}
    />
  );
}
const meta = { title: "Patterns/Snippet", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
