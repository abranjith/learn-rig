import type { Today } from "@learn-rig/contract";
import { Card, QuestList, Text } from "@learn-rig/ui";
import { homeCopy } from "../../copy/home.js";
import { terms } from "../../copy/terms.js";
import { questTitle } from "../game/quest-titles.js";
import { useGameChrome } from "../game/use-game-chrome.js";

/** Today's goals; hidden with game elements off and when the day has no goals. */
export function GoalsCard({ quests }: { quests: Today["quests"] }) {
  const game = useGameChrome();
  if (!game || quests.length === 0) return null;
  const done = quests.filter((quest) => quest.done).length;
  return (
    <Card className="relative gap-3 border border-border px-6" data-testid="goals-card">
      <Text size="sm" tone="muted" className="absolute top-5 right-6 sm:top-6 lg:top-8">
        {homeCopy.goalsDone(done, quests.length)}
      </Text>
      <QuestList
        labels={{ heading: terms.todaysGoals }}
        quests={quests.map((quest) => ({ ...quest, id: quest.key, title: questTitle(quest) }))}
      />
    </Card>
  );
}
