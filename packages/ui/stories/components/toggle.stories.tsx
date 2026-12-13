import type { Meta, StoryObj } from "@storybook/react-vite";
import { Toggle } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <Toggle aria-label="Bold" defaultPressed>
      Bold
    </Toggle>
  );
}

const meta = { title: "Components/Toggle", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
