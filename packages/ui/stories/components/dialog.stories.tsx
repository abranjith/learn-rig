import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button>Open dialog</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Undo these changes?</DialogTitle>
          <DialogDescription>Its commits are undone in one restoring commit.</DialogDescription>
        </DialogHeader>
        <DialogFooter showCloseButton>
          <Button variant="danger">Undo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const meta = { title: "Components/Dialog", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
