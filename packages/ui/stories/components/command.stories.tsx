import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Showcase() {
  return (
    <Command label="Search" className="max-w-sm rounded-md border">
      <CommandInput placeholder="Search…" aria-label="Search" />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>
        <CommandGroup heading="Topics">
          <CommandItem>Routing basics</CommandItem>
          <CommandItem>Present tense verbs</CommandItem>
          <CommandItem>Breathing rhythm</CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

const meta = { title: "Components/Command", component: Showcase } satisfies Meta<typeof Showcase>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Showcase />);
