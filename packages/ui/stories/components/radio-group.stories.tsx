import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId } from "react";
import { Label, RadioGroup, RadioGroupItem } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  const id = useId();
  return (
    <RadioGroup defaultValue="a" aria-label="Answer">
      {["a", "b", "c"].map((value) => (
        <div key={value} className="flex items-center gap-2">
          <RadioGroupItem
            value={value}
            id={`radio-${value}-${id}`}
            aria-label={`Option ${value}`}
          />
          <Label>Option {value}</Label>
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
