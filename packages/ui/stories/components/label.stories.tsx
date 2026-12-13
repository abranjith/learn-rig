import type { Meta, StoryObj } from "@storybook/react-vite";
import { Label, Switch } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <div className="flex items-center gap-2">
      <Switch id="label-story" />
      <Label htmlFor="label-story">Calm mode</Label>
    </div>
  );
}

const meta = { title: "Components/Label", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
