import { Badge, StreakBadge, XpCounter } from "@learn-rig/ui";
import { useEffect, useRef, useState } from "react";
import { NavLink } from "react-router";
import { useToday } from "../../api/queries.js";
import { shellCopy } from "../../copy/shell.js";
import * as paths from "../../routes/paths.js";
import { QuestAnnouncer } from "../game/quest-announcer.js";
import { useGameChrome } from "../game/use-game-chrome.js";

/** XP gained since the last value seen, kept until the next change. */
function useDelta(value: number | undefined) {
  const previous = useRef(value);
  const [delta, setDelta] = useState<number>();
  useEffect(() => {
    if (value === undefined) return;
    if (previous.current !== undefined && value > previous.current)
      setDelta(value - previous.current);
    previous.current = value;
  }, [value]);
  return delta;
}

/** Header links to Today (with the due count) and Profile, plus XP and streak outside calm mode. */
export function ProgressHeader() {
  const { data } = useToday();
  const game = useGameChrome();
  const delta = useDelta(data?.summary.xp);
  const due = data?.due.total ?? 0;
  return (
    <>
      <NavLink to={paths.review()} className="inline-flex items-center gap-1.5">
        {shellCopy.today}
        {due > 0 && " "}
        {due > 0 && <Badge>{due}</Badge>}
      </NavLink>
      <NavLink to={paths.journey()}>{shellCopy.profile}</NavLink>
      {data && game && (
        <span className="flex flex-wrap items-center gap-3" data-testid="progress-chrome">
          <QuestAnnouncer today={data} />
          <XpCounter value={data.summary.xp} delta={delta} />
          <StreakBadge
            days={data.summary.streak.days}
            freezes={data.summary.streak.freezes.held}
            maxFreezes={data.summary.streak.freezes.max}
            atRisk={data.summary.streak.atRisk}
          />
        </span>
      )}
    </>
  );
}
