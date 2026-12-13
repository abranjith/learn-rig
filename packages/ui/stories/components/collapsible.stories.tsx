import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <Collapsible defaultOpen className="flex max-w-sm flex-col gap-2">
      <CollapsibleTrigger asChild>
        <Button variant="outline">Toggle details</Button>
      </CollapsibleTrigger>
      <CollapsibleContent>Hidden details, shown when open.</CollapsibleContent>
    </Collapsible>
  );
}

const meta = { title: "Components/Collapsible", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
