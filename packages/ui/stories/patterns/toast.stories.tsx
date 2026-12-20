import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button, Toast } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

/** Shown in the top layer with `popover="manual"`; a fixed box where popover is missing. */
function Showcase() {
  const [open, setOpen] = useState(true);
  return (
    <div className="min-h-32">
      <Button variant="outline" onClick={() => setOpen(true)}>
        Show message
      </Button>
      <Toast
        open={open}
        onOpenChange={setOpen}
        duration={60_000}
        message="Game elements off"
        action={{ label: "Undo", onClick: () => {} }}
      />
    </div>
  );
}

const meta = { title: "Patterns/Toast", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
