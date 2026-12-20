import { useEffect, useState } from "react";
import { useSettings, useToday } from "../../api/queries.js";
import { readSeenLevel, writeSeenLevel } from "../../lib/storage.js";
import { levelUpMoment } from "../journey/journey-model.js";
import { LevelUpDialog } from "./level-up-dialog.js";
import { useLevelUpHeld } from "./level-up-hold.js";
import { useGameChrome } from "./use-game-chrome.js";

export function LevelUpWatcher() {
  const game = useGameChrome();
  const settings = useSettings();
  const today = useToday();
  const held = useLevelUpHeld();
  const [seen, setSeen] = useState(readSeenLevel);
  const summary = today.isSuccess && !settings.isPending ? today.data.summary : undefined;
  const level = summary?.level;
  useEffect(() => {
    if (level !== undefined && level !== seen && (!game || seen === undefined || level < seen)) {
      writeSeenLevel(level);
      setSeen(level);
    }
  }, [level, seen, game]);
  const moment = summary && levelUpMoment(seen, summary);
  if (!moment || !summary || held || !game) return null;
  return (
    <LevelUpDialog
      moment={moment}
      remaining={summary.nextLevelXp - summary.xp}
      onDismiss={() => {
        writeSeenLevel(moment.to);
        setSeen(moment.to);
      }}
    />
  );
}
