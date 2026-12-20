import { AppendixSection } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

function Example({ open = false }: { open?: boolean }) {
  return (
    <AppendixSection
      title="About this course"
      hint="Sources and versions"
      icon="info"
      tone="neutral"
      defaultOpen={open}
    >
      Every step links to where it came from.
    </AppendixSection>
  );
}
const meta = { title: "Components/AppendixSection", component: Example };
export default meta;
export const Closed = {};
export const Open = { args: { open: true } };
export const Themes = themesStory(() => <Example open />);
