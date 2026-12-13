import type { StoryObj } from "@storybook/react-vite";
import type { ReactElement } from "react";

/**
 * A story rendered once per theme, side by side, so the a11y test checks every theme in one
 * run. Every component and pattern story file exports one as `Themes`.
 */
export function themesStory(render: () => ReactElement): StoryObj {
  return { globals: { theme: "side-by-side" }, render };
}
