import { useState } from "react";
import { RankCharacter, type RankStage } from "../../src/index.ts";
import { themesStory } from "../support/themes-story.tsx";

const meta = { title: "Patterns/RankCharacter", component: RankCharacter };
export default meta;
const stages: RankStage[] = ["seed", "sprout", "sapling", "bloom", "grove"];
function Gallery() {
  return (
    <>
      {(["sm", "md", "lg"] as const).map((size) => (
        <div className="flex flex-wrap" key={size}>
          {stages.map((stage) => (
            <RankCharacter key={stage} size={size} stage={stage} motion="auto" />
          ))}
        </div>
      ))}
    </>
  );
}
export const Themes = themesStory(Gallery);
export const Motion = () => (
  <div data-character-host="">
    {(["auto", "hover", "still"] as const).map((motion) => (
      <RankCharacter key={motion} motion={motion} size="md" stage="sprout" />
    ))}
  </div>
);
export function Grow() {
  const [index, setIndex] = useState(0);
  return (
    <button type="button" onClick={() => setIndex((index + 1) % 5)}>
      Grow
      <RankCharacter stage={stages[index] ?? "seed"} size="md" motion="auto" />
    </button>
  );
}
