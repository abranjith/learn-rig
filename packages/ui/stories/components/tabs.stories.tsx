import type { Meta, StoryObj } from "@storybook/react-vite";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <Tabs defaultValue="read" className="max-w-sm">
      <TabsList aria-label="Lesson">
        <TabsTrigger value="read">Read</TabsTrigger>
        <TabsTrigger value="practice">Practice</TabsTrigger>
      </TabsList>
      <TabsContent value="read">Reading panel.</TabsContent>
      <TabsContent value="practice">Practice panel.</TabsContent>
    </Tabs>
  );
}

const meta = { title: "Components/Tabs", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
