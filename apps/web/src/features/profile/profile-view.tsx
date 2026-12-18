import { MASTERY_STATES } from "@learn-rig/contract";
import {
  Badge,
  Heading,
  MasteryBadge,
  Progress,
  Skeleton,
  StreakBadge,
  Text,
  XpCounter,
} from "@learn-rig/ui";
import { Link } from "react-router";
import { useProfile } from "../../api/queries.js";
import { TierSummary } from "../collection/collection-card.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import { ErrorView } from "../shell/error-view.js";

/** The learner's level, XP and streaks, and mastery per rig. */
export function ProfileView() {
  const query = useProfile();
  const game = useGameChrome();
  if (query.isPending) return <Skeleton className="h-60" aria-label="Loading profile" />;
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  const { summary, rigs } = query.data;
  const span = summary.nextLevelXp - summary.levelStartXp;
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="profile-heading">
        <Heading id="profile-heading" level={1}>
          Profile
        </Heading>
        <Text size="lg">Level {summary.level}</Text>
        {game && (
          <>
            <Progress
              value={summary.xp - summary.levelStartXp}
              max={span}
              aria-label={`Level ${summary.level} progress`}
            />
            <Text tone="muted">
              {summary.nextLevelXp - summary.xp} XP to level {summary.level + 1}
            </Text>
          </>
        )}
        {!game ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
            <dt>XP</dt>
            <dd>{summary.xp}</dd>
            <dt>Freezes held:</dt>
            <dd>
              {summary.streak.freezes.held} of {summary.streak.freezes.max}
            </dd>
            <dt>Streak</dt>
            <dd>{summary.streak.days} days</dd>
            <dt>Best streak</dt>
            <dd>{summary.streak.best} days</dd>
          </dl>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <XpCounter value={summary.xp} />
            <StreakBadge
              days={summary.streak.days}
              freezes={summary.streak.freezes.held}
              maxFreezes={summary.streak.freezes.max}
              atRisk={summary.streak.atRisk}
            />
            <Text as="span" tone="muted">
              Best streak: {summary.streak.best} days
            </Text>
          </div>
        )}
      </section>
      <section className="space-y-3" aria-labelledby="profile-rigs-heading">
        <Heading id="profile-rigs-heading" level={2}>
          Rigs
        </Heading>
        {rigs.length === 0 ? (
          <Text>No rigs yet. Add one from the library.</Text>
        ) : (
          <ul className="divide-y divide-border">
            {rigs.map((rig) => (
              <li key={rig.uuid} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    className="font-semibold underline"
                    to={`/rigs/${encodeURIComponent(rig.uuid)}`}
                  >
                    {rig.title}
                  </Link>
                  {rig.availability !== "available" && <Badge>{rig.availability}</Badge>}
                </div>
                {game && <TierSummary counts={rig.collection} />}
                <ul className="flex flex-wrap gap-4" aria-label={`${rig.title} mastery`}>
                  {MASTERY_STATES.map((state) => (
                    <li key={state} className="inline-flex items-center gap-1.5">
                      <MasteryBadge state={state} />
                      <Text as="span" className="tabular-nums">
                        {rig.mastery[state]}
                      </Text>
                    </li>
                  ))}
                </ul>
                <Text tone="muted">
                  {rig.reviewItems} {rig.reviewItems === 1 ? "review item" : "review items"} ·{" "}
                  {rig.nodes} {rig.nodes === 1 ? "topic" : "topics"}
                </Text>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
