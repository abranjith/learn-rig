import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge, HIGHLIGHT_TONES } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <div className="flex flex-wrap gap-2">
      {(
        ["neutral", "accent", "success", "warning", "danger", "info", ...HIGHLIGHT_TONES] as const
      ).map((tone) => (
        <Badge key={tone} tone={tone}>
          {tone}
        </Badge>
      ))}
    </div>
  );
}

const meta = { title: "Components/Badge", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
