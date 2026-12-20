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
import { gameCopy } from "../../copy/game.js";
import {
  courseProgress,
  dayCount,
  homeCopy,
  levelProgress,
  masteryName,
  scoreOf,
} from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { TierSummary } from "../collection/collection-card.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import { ErrorView } from "../shell/error-view.js";

/** The learner's level, XP and streaks, and mastery per rig. */
export function ProfileView() {
  const query = useProfile();
  const game = useGameChrome();
  if (query.isPending)
    return <Skeleton className="h-60" aria-label={gameCopy.loadingYourJourney} />;
  if (query.isError) return <ErrorView error={query.error} retry={() => void query.refetch()} />;
  const { summary, rigs } = query.data;
  const span = summary.nextLevelXp - summary.levelStartXp;
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="profile-heading">
        <Heading id="profile-heading" level={1}>
          {gameCopy.yourJourney}
        </Heading>
        <Text size="lg">
          {gameCopy.level} {summary.level}
        </Text>
        {game && (
          <>
            <Progress
              value={summary.xp - summary.levelStartXp}
              max={span}
              aria-label={levelProgress(summary.level)}
            />
            <Text tone="muted">
              {summary.nextLevelXp - summary.xp} {gameCopy.xpToLevel} {summary.level + 1}
            </Text>
          </>
        )}
        {!game ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
            <dt>{gameCopy.xp}</dt>
            <dd>{summary.xp}</dd>
            <dt>{gameCopy.streakSavers}</dt>
            <dd>{scoreOf(summary.streak.freezes.held, summary.streak.freezes.max)}</dd>
            <dt>{gameCopy.streak}</dt>
            <dd>{dayCount(summary.streak.days)}</dd>
            <dt>{gameCopy.bestStreak}</dt>
            <dd>{dayCount(summary.streak.best)}</dd>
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
              {gameCopy.bestStreakText} {dayCount(summary.streak.best)}
            </Text>
          </div>
        )}
      </section>
      <section className="space-y-3" aria-labelledby="profile-rigs-heading">
        <Heading id="profile-rigs-heading" level={2}>
          {gameCopy.courses}
        </Heading>
        {rigs.length === 0 ? (
          <Text>{gameCopy.noCourses}</Text>
        ) : (
          <ul className="divide-y divide-border">
            {rigs.map((rig) => (
              <li key={rig.uuid} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link className="font-semibold underline" to={paths.course(rig.uuid)}>
                    {rig.title}
                  </Link>
                  {rig.availability !== "available" && (
                    <Badge>{homeCopy.availability[rig.availability]}</Badge>
                  )}
                </div>
                {game && <TierSummary counts={rig.collection} />}
                <ul className="flex flex-wrap gap-4" aria-label={masteryName(rig.title)}>
                  {MASTERY_STATES.map((state) => (
                    <li key={state} className="inline-flex items-center gap-1.5">
                      <MasteryBadge state={state} />
                      <Text as="span" className="tabular-nums">
                        {rig.mastery[state]}
                      </Text>
                    </li>
                  ))}
                </ul>
                <Text tone="muted">{courseProgress(rig.reviewItems, rig.nodes)}</Text>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
