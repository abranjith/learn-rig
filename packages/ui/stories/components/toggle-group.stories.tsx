import type { Meta, StoryObj } from "@storybook/react-vite";
import { ToggleGroup, ToggleGroupItem } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <ToggleGroup type="single" defaultValue="scroll" aria-label="Reading mode">
      <ToggleGroupItem value="step">Step</ToggleGroupItem>
      <ToggleGroupItem value="scroll">Scroll</ToggleGroupItem>
    </ToggleGroup>
  );
}

const meta = { title: "Components/ToggleGroup", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
