import type { Meta, StoryObj } from "@storybook/react-vite";
import { IconButton } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <div className="flex gap-2">
      <IconButton icon="source" label="Sources" />
      <IconButton icon="flag" label="Report a problem" />
      <IconButton icon="settings" label="Settings" variant="outline" />
      <IconButton icon="search" label="Search" />
      <IconButton icon="close" label="Close" size="sm" />
    </div>
  );
}
const meta = { title: "Components/IconButton", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
