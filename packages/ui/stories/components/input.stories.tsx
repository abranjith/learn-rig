import type { Meta, StoryObj } from "@storybook/react-vite";
import { Input, Label } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <div className="flex max-w-sm flex-col gap-2">
      <Label htmlFor="input-story">Course name</Label>
      <Input id="input-story" placeholder="My course" />
    </div>
  );
}

const meta = { title: "Components/Input", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
