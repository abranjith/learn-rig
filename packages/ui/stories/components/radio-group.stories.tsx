import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId } from "react";
import { Label, RadioGroup, RadioGroupItem } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  const id = useId();
  return (
    <RadioGroup defaultValue="a" aria-label="Answer">
      {["a", "b", "c"].map((value) => (
        <div key={value} className="flex items-start gap-3 leading-6">
          <RadioGroupItem
            className="mt-0.5"
            value={value}
            id={`radio-${value}-${id}`}
            aria-label={`Option ${value}`}
          />
          <Label className="leading-6" htmlFor={`radio-${value}-${id}`}>
            Option {value}
          </Label>
        </div>
      ))}
    </RadioGroup>
  );
}

const meta = { title: "Components/RadioGroup", component: Showcase } satisfies Meta<
  typeof Showcase
>;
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
