import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScrollArea, Text } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const LINES = Array.from({ length: 20 }, (_, index) => `Line ${index + 1}`);

function Showcase() {
  return (
    <ScrollArea className="h-32 max-w-sm rounded-md border p-3">
      {LINES.map((line) => (
        <Text key={line} size="sm">
          {line}
        </Text>
      ))}
    </ScrollArea>
  );
}

const meta = { title: "Components/ScrollArea", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
