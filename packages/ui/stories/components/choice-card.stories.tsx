import type { Meta, StoryObj } from "@storybook/react-vite";
import { Checkbox, ChoiceCard } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <div className="grid gap-2">
      <ChoiceCard control={<Checkbox />}>Choose this option</ChoiceCard>
      <ChoiceCard state="incorrect" control={<Checkbox disabled defaultChecked />}>
        First choice
      </ChoiceCard>
      <ChoiceCard state="answer" control={<Checkbox disabled />}>
        Second choice
      </ChoiceCard>
    </div>
  );
}
const meta = { title: "Components/ChoiceCard", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
