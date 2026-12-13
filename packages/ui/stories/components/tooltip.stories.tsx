import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="outline">Hover me</Button>
        </TooltipTrigger>
        <TooltipContent>Tooltip text</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const meta = { title: "Components/Tooltip", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
