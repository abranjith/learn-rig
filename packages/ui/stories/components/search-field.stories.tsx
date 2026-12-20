import type { Meta, StoryObj } from "@storybook/react-vite";
import { SearchField } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <div className="space-y-4">
      <div className="w-[560px] max-w-full">
        <SearchField label="Search lessons, topics and pages" shortcut="Ctrl K" onOpen={() => {}} />
      </div>
      <div className="w-[200px]">
        <SearchField label="Search lessons" shortcut="Ctrl K" onOpen={() => {}} />
      </div>
    </div>
  );
}

const meta = { title: "Components/SearchField", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
