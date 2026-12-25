import {
  Button,
  Icon,
  RankCharacter,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@learn-rig/ui";
import { Link, useLocation } from "react-router";
import { useToday } from "../../api/queries.js";
import { rankNames } from "../../copy/game.js";
import { shellCopy } from "../../copy/shell.js";
import * as paths from "../../routes/paths.js";
import { QuestAnnouncer } from "../game/quest-announcer.js";
import { useGameChrome } from "../game/use-game-chrome.js";
import { rankFor } from "../journey/journey-model.js";

export function JourneyChip() {
  const { pathname } = useLocation();
  const game = useGameChrome();
  const { data } = useToday();
  if (!game)
    return (
      <Button asChild variant="ghost" size="icon">
        <Link to={paths.journey()} aria-label={shellCopy.yourJourney} data-testid="journey-chip">
          <Icon name="profile" />
        </Link>
      </Button>
    );
  const streak = data?.summary.streak;
  const days = streak?.days ?? 0;
  const atRisk = streak?.atRisk ?? false;
  const stage = rankFor(data?.summary.level ?? 1);
  const name = !data
    ? shellCopy.yourJourney
    : `${shellCopy.journeyStreak(rankNames[stage], days)}${atRisk ? `. ${shellCopy.readToday}` : ""}`;
  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              to={paths.journey()}
              aria-label={name}
              data-testid="journey-chip"
              data-character-host=""
              data-at-risk={atRisk ? "true" : undefined}
              className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-surface py-1 pr-3 pl-1 font-semibold text-fg motion-fast transition-colors outline-none hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RankCharacter
                stage={stage}
                size="sm"
                motion={pathname === paths.journey() ? "still" : "auto"}
              />
              <span
                aria-hidden="true"
                className="hidden @5xl:group-not-has-data-[slot=build-chip]/bar:inline"
              >
                {shellCopy.yourJourney}
              </span>
              <span
                aria-hidden="true"
                className={atRisk ? "min-w-[1ch] text-hl-coral-ink" : "min-w-[1ch]"}
                data-testid="journey-streak"
              >
                {data ? days : null}
              </span>
            </Link>
          </TooltipTrigger>
          <TooltipContent>{shellCopy.yourJourney}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      {data && (
        <span className="sr-only">
          <QuestAnnouncer today={data} />
        </span>
      )}
    </>
  );
}
