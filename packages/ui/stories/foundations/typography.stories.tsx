import type { Meta, StoryObj } from "@storybook/react-vite";
import { Heading, Prose, Text } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Typography() {
  return (
    <div className="flex flex-col gap-4">
      <Heading level={1} size="display">
        Display
      </Heading>
      <Heading level={1}>Heading level 1</Heading>
      <Heading level={2}>Heading level 2</Heading>
      <Heading level={3}>Heading level 3</Heading>
      <Heading level={4}>Heading level 4</Heading>
      <Text size="xs">Small labels</Text>
      <Text size="reading">Reading text for lessons.</Text>
      <Text size="lg">Large body text for lead paragraphs.</Text>
      <Text>Body text in the foreground token.</Text>
      <Text tone="muted" size="sm">
        Muted small text for secondary details.
      </Text>
      <Prose>
        <h2>Rendered Markdown</h2>
        <p>
          A subnet is a slice of a network's address range. Think of it as a <strong>floor</strong>{" "}
          of an office building, reached by <a href="#prose">one stairwell</a>.
        </p>
        <ul>
          <li>Prose follows the theme tokens.</li>
          <li>
            Inline <code>code</code> uses the mono font.
          </li>
        </ul>
        <blockquote>Where this breaks: floors do not route traffic to each other.</blockquote>
      </Prose>
    </div>
  );
}

const meta = { title: "Foundations/Typography", component: Typography } satisfies Meta<
  typeof Typography
>;
export default meta;

export const Default: StoryObj<typeof meta> = {};
export const Themes = themesStory(() => <Typography />);
