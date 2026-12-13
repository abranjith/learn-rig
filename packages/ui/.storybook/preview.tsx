import type { Preview } from "@storybook/react-vite";
import "../src/styles.css";
import { THEME_GLOBAL_VALUES, withTheme } from "./decorators.tsx";

const preview: Preview = {
  decorators: [withTheme],
  globalTypes: {
    theme: {
      description: "Theme (side-by-side renders every theme)",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [...THEME_GLOBAL_VALUES],
        dynamicTitle: true,
      },
    },
    calm: {
      description: "Calm mode: motion off",
      toolbar: { title: "Calm", icon: "lightning", items: ["off", "on"], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: "light", calm: "off" },
  parameters: {
    layout: "fullscreen",
    a11y: {
      // Fail the story test on any violation (WCAG 2.2 AA).
      test: "error",
      options: {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      },
    },
  },
};

export default preview;
