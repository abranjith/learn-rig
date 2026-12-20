import type { Profile } from "@learn-rig/contract";
import { Card, Heading, Icon, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { journeyCopy, terms, wonCount } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { challengeTotals } from "./journey-model.js";
export function ChallengesCard({ profile }: { profile: Profile }) {
  const { total, won, courses } = challengeTotals(profile);
  if (!total) return null;
  const first = courses[0];
  const content = (
    <>
      <Heading level={2} className="flex flex-wrap items-center gap-2" size="xl">
        <Icon name="trophy" />
        {terms.challenges} · {wonCount(won, total)}
      </Heading>
      <Text>{journeyCopy.challenge}</Text>
    </>
  );
  if (first && courses.length === 1)
    return (
      <Link className="rounded-card hover:underline" to={paths.challenges(first.uuid)}>
        <Card className="h-full gap-3 px-6">{content}</Card>
      </Link>
    );
  return (
    <Card className="gap-3 px-6">
      <section className="space-y-3">
        {content}
        {courses.map((c) => (
          <Link key={c.uuid} className="block underline" to={paths.challenges(c.uuid)}>
            {c.title}: {wonCount(c.won, c.total)}
          </Link>
        ))}
      </section>
    </Card>
  );
}
