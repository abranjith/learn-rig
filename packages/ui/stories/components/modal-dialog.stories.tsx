import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button, ModalDialog, Text } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

/**
 * A native `<dialog>` opened with `showModal()`. Escape, a backdrop click and Close all close it,
 * and focus returns to the button. Browsers without `showModal` get the Radix dialog instead.
 */
function Showcase({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open dialog
      </Button>
      <ModalDialog open={open} onOpenChange={setOpen} label="Search everything">
        <div className="space-y-4 p-6">
          <Text>Press Escape or click outside to close.</Text>
          <Button onClick={() => setOpen(false)}>Close</Button>
        </div>
      </ModalDialog>
    </>
  );
}

const meta = { title: "Components/ModalDialog", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
