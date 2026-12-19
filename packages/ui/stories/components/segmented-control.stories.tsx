import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { SegmentedControl } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  const [value, setValue] = useState("map");
  return (
    <SegmentedControl
      label="View"
      value={value}
      onValueChange={setValue}
      options={[
        { value: "map", label: "Map" },
        { value: "topics", label: "Topics" },
        { value: "review", label: "Review", disabled: true, hint: "Complete a lesson first" },
      ]}
    />
  );
}
const meta = { title: "Components/SegmentedControl", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
