import { Heading, RankLadder } from "@learn-rig/ui";
import * as labels from "../../copy/game.js";
import { RANKS, type RankId } from "./journey-model.js";
export function RankSection({ rank }: { rank: RankId }) {
  return (
    <section className="space-y-4">
      <Heading level={2}>{labels.journeyCopy.growth}</Heading>
      <RankLadder ranks={RANKS} current={rank} labels={labels} />
    </section>
  );
}
