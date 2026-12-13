import type { Meta, StoryObj } from "@storybook/react-vite";
import { Label, Textarea } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <div className="flex max-w-sm flex-col gap-2">
      <Label htmlFor="textarea-story">Your answer</Label>
      <Textarea id="textarea-story" placeholder="Describe your design…" />
    </div>
  );
}

const meta = { title: "Components/Textarea", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
