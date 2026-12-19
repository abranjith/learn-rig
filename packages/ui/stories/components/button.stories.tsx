import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, Icon } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {(["primary", "secondary", "outline", "ghost", "danger", "link"] as const).map((variant) => (
        <Button key={variant} variant={variant}>
          {variant}
        </Button>
      ))}
      <Button size="sm">Small</Button>
      <Button size="lg">Large</Button>
      <Button size="icon" aria-label="Settings">
        <Icon name="settings" />
      </Button>
      <Button size="icon-sm" variant="outline" aria-label="Close">
        <Icon name="close" />
      </Button>
      <Button disabled>Disabled</Button>
    </div>
  );
}

const meta = { title: "Components/Button", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
