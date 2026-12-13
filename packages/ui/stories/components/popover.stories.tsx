import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, Popover, PopoverContent, PopoverTrigger } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">Sources</Button>
      </PopoverTrigger>
      <PopoverContent>Two sources cited for this step.</PopoverContent>
    </Popover>
  );
}

const meta = { title: "Components/Popover", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
