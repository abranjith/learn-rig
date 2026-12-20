import { XpRing } from "../../src/index.ts";

const values = [0, 0.42, 1];

import { themesStory } from "../support/themes-story.tsx";

const meta = { title: "Patterns/XpRing", component: XpRing };
export default meta;
export const Themes = themesStory(() => (
  <>
    {values.map((value) => (
      <XpRing key={value} label="Level progress" value={value}>
        XP
      </XpRing>
    ))}
  </>
));
