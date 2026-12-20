import {
  Button,
  Icon,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@learn-rig/ui";
import { Link } from "react-router";
import { useToday } from "../../api/queries.js";
import { shellCopy } from "../../copy/shell.js";
import * as paths from "../../routes/paths.js";
import { QuestAnnouncer } from "../game/quest-announcer.js";
import { useGameChrome } from "../game/use-game-chrome.js";

/**
 * The header's link to Your journey. With game elements on it shows a glyph and the streak; the
 * glyph is a placeholder until the rank character (FEAT-020).
 * STUB: FEAT-020 replaces the tinted flame with RankCharacter({ stage: rankFor(level), size: 32 })
 * and adds the rank name to the accessible name.
 */
export function JourneyChip() {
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
  const name = `${shellCopy.journeyStreak(days)}${atRisk ? `. ${shellCopy.readToday}` : ""}`;
  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              to={paths.journey()}
              aria-label={name}
              data-testid="journey-chip"
              data-at-risk={atRisk ? "true" : undefined}
              className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-surface py-1 pr-3 pl-1 font-semibold text-fg motion-fast transition-colors outline-none hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                aria-hidden="true"
                className="inline-flex size-8 items-center justify-center rounded-full bg-hl-yellow-soft"
              >
                <Icon name="streak" size="sm" className="animate-flicker text-streak" />
              </span>
              <span
                aria-hidden="true"
                className={atRisk ? "text-hl-coral-ink" : undefined}
                data-testid="journey-streak"
              >
                {days}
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
