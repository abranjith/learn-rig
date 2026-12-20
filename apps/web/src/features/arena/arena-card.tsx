import { Card, CardContent, CardHeader, CardTitle, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { useArena } from "../../api/queries.js";
import { challengesCopy, passCount } from "../../copy/challenges.js";
import * as paths from "../../routes/paths.js";
import { bossHeading } from "./boss-heading.js";

/** The rig home's Arena card; shown once any boss has scenarios. */
export function ArenaCard({ rig }: { rig: string }) {
  const arena = useArena(rig);
  if (!arena.data?.tracks.some(({ scenarios }) => scenarios.length > 0)) return null;
  const { counts, boss } = arena.data;
  return (
    <Card data-testid="arena-card">
      <CardHeader>
        <CardTitle>{challengesCopy.challenges}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <Text as="span">
          {bossHeading(boss.noun)}: {passCount(counts.passed, counts.bosses)}
        </Text>
        <Link className="text-accent underline" to={paths.challenges(rig)}>
          {challengesCopy.challenges}
        </Link>
      </CardContent>
    </Card>
  );
}
