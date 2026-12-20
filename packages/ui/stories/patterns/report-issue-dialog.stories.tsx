import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button, ReportIssueDialog } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Report a problem</Button>
      <ReportIssueDialog
        open={open}
        onOpenChange={setOpen}
        subject="First step"
        onSubmit={async () => setOpen(false)}
      />
    </>
  );
}
const meta = { title: "Patterns/Report issue dialog", component: Showcase } satisfies Meta<
  typeof Showcase
>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
