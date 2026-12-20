import { StreakWeek } from "../../src/index.ts";

const days = (
  ["learned", "saved", "missed", "open", "upcoming", "upcoming", "upcoming"] as const
).map((state, i) => ({ state, date: String(i), weekday: i, isToday: i === 3 }));
const labels = {
  week: "This week",
  narrow: (i: number) => "MTWTFSS".charAt(i),
  day: (i: number, state: string) => `Day ${i} ${state}`,
};

import { themesStory } from "../support/themes-story.tsx";

const meta = { title: "Patterns/StreakWeek", component: StreakWeek };
export default meta;
export const Themes = themesStory(() => <StreakWeek days={days} labels={labels} />);
