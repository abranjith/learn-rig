import type { ProgressSummary, Today } from "@learn-rig/contract";
import { Button, Card, Heading, Icon, QuestList, StreakWeek, Text } from "@learn-rig/ui";
import { Link } from "react-router";
import { dayCount, gameCopy, journeyCopy, scoreOf, weekLabels } from "../../copy/index.js";
import * as paths from "../../routes/paths.js";
import { questTitle } from "../game/quest-titles.js";
import { streakWeek } from "./journey-model.js";
export function StreakCards({
  streak,
  today,
}: {
  streak: ProgressSummary["streak"];
  today: Today | undefined;
}) {
  const next = today?.suggestions[0];
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-4">
      <Card className="gap-3 bg-hl-coral-soft px-5">
        <Heading level={2} size="xl" className="flex items-center gap-2">
          <Icon name="streak" />
          {gameCopy.streak}
        </Heading>
        <strong className="font-display text-3xl">{dayCount(streak.days)}</strong>
        <Text>{journeyCopy.daily}</Text>
        {today && <StreakWeek days={streakWeek(today.localDay, streak)} labels={weekLabels} />}
      </Card>
      <Card className="gap-3 bg-hl-sky-soft px-5">
        <Heading level={2} size="xl" className="flex items-center gap-2">
          <Icon name="freeze" />
          {gameCopy.streakSavers}
        </Heading>
        <strong className="font-display text-3xl">
          {scoreOf(streak.freezes.held, streak.freezes.max)}
        </strong>
        <Text>{journeyCopy.saver}</Text>
      </Card>
      {today && (
        <Card className="gap-3 px-5">
          <QuestList
            labels={{ heading: journeyCopy.goals }}
            quests={today.quests.map((q) => ({ ...q, id: q.key, title: questTitle(q) }))}
          />
          {today.quests.some((q) => !q.done) && (
            <Button asChild>
              <Link to={next ? paths.lesson(next.rigUuid, next.nodeId, next.level) : paths.home()}>
                {journeyCopy.resume}
              </Link>
            </Button>
          )}
        </Card>
      )}
    </div>
  );
}
