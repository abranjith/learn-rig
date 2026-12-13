import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId } from "react";
import { Checkbox, Label } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  const id = `check-${useId()}`;
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} defaultChecked />
      <Label htmlFor={id}>Remember me</Label>
    </div>
  );
}

const meta = { title: "Components/Checkbox", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
