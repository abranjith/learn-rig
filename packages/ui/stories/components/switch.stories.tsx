import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId } from "react";
import { Label, Switch } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  const id = useId();
  return (
    <div className="flex items-start gap-3 leading-6">
      <Switch id={id} />
      <Label className="leading-6" htmlFor={id}>
        Step mode
      </Label>
      <Switch defaultChecked size="sm" aria-label="Hints" />
    </div>
  );
}

const meta = { title: "Components/Switch", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);

/** Align the first line with half the difference between line height and control height. */
export const InAFormRow: StoryObj<typeof meta> = {
  name: "In a form row",
  render: () => (
    <div className="max-w-48 p-4 bg-surface">
      <Showcase />
    </div>
  ),
};
