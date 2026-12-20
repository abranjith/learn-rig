import { RankLadder } from "../../src/index.ts";

const ranks = [
  { id: "seed", fromXp: 0 },
  { id: "sprout", fromXp: 100 },
  { id: "sapling", fromXp: 600 },
  { id: "bloom", fromXp: 1500 },
  { id: "grove", fromXp: 3600 },
] as const;
const labels = {
  rankNames: { seed: "Seed", sprout: "Sprout", sapling: "Sapling", bloom: "Bloom", grove: "Grove" },
  fromXp: (xp: number) => `From ${xp} XP`,
  youAreHere: "You are here",
};

import { themesStory } from "../support/themes-story.tsx";

const meta = { title: "Patterns/RankLadder", component: RankLadder };
export default meta;
export const Themes = themesStory(() => (
  <RankLadder ranks={ranks} labels={labels} current="seed" />
));
export const Stages = () => (
  <>
    {ranks.map((r) => (
      <RankLadder key={r.id} ranks={ranks} labels={labels} current={r.id} />
    ))}
  </>
);
