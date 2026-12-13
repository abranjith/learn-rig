import type { Meta, StoryObj } from "@storybook/react-vite";
import { Progress } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return <Progress value={60} aria-label="Phase progress" className="max-w-sm" />;
}

const meta = { title: "Components/Progress", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
