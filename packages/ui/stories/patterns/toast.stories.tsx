import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button, Toast } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

/**
 * Shown in the top layer with `popover="manual"`; a fixed box where popover is missing. Its live
 * region reads the message and the F8 hint; hovering or focusing it pauses the timer.
 */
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
        actionHint="Press F8 to undo."
        action={{ label: "Undo", onClick: () => {} }}
      />
    </div>
  );
}

const meta = { title: "Patterns/Toast", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
