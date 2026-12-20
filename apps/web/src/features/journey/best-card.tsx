import type { RecentBest } from "@learn-rig/contract";
import { Card, Heading, Icon, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { bestLabel, journeyCopy, terms } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
export function BestCard({ bests }: { bests: RecentBest[] }) {
  return (
    <Card className="gap-3 px-6">
      <Heading level={2} size="xl" className="flex items-center gap-2">
        <Icon name="history" />
        {terms.beatYourBest}
      </Heading>
      {bests.length ? (
        bests.map(({ nodeId, nodeTitle, depth, rigUuid, best }) => {
          const href = paths.replay(rigUuid, nodeId, depth);
          return (
            <Link className="underline" key={href} to={href}>
              {bestLabel(nodeTitle, best.correct, best.total)}
            </Link>
          );
        })
      ) : (
        <Text>{journeyCopy.noBest}</Text>
      )}
    </Card>
  );
}
