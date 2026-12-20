import type { Meta, StoryObj } from "@storybook/react-vite";
import { useId, useState } from "react";
import { FilterChips } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const options = [
  { value: "all", label: "All" },
  { value: "lessons", label: "Lessons" },
  { value: "courses", label: "Courses" },
  { value: "pages", label: "Pages and actions" },
  { value: "words", label: "Words" },
] as const;

function Showcase() {
  const [value, setValue] = useState<(typeof options)[number]["value"]>("all");
  return (
    <FilterChips
      legend="Show"
      name={useId()}
      options={options}
      value={value}
      onValueChange={setValue}
    />
  );
}

const meta = { title: "Components/FilterChips", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
