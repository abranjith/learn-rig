import type { Meta, StoryObj } from "@storybook/react-vite";
import { ICON_NAMES, Icon, Text } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Icons() {
  return (
    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
      {ICON_NAMES.map((name) => (
        <li
          key={name}
          className="flex flex-col items-center gap-1 rounded-md border bg-surface p-3"
        >
          <Icon name={name} size="lg" />
          <Text as="span" size="sm" tone="muted" className="font-mono">
            {name}
          </Text>
        </li>
      ))}
    </ul>
  );
}

const meta = { title: "Foundations/Icons", component: Icons } satisfies Meta<typeof Icons>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Icons />);
