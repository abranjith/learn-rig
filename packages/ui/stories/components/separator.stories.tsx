import type { Meta, StoryObj } from "@storybook/react-vite";
import { Separator, Text } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <div className="flex max-w-sm flex-col gap-3">
      <Text>Above</Text>
      <Separator />
      <Text>Below</Text>
    </div>
  );
}

const meta = { title: "Components/Separator", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
