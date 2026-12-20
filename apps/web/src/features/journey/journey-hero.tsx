import type { ProgressSummary } from "@learn-rig/contract";
import {
  Card,
  Heading,
  Highlight,
  RankCharacter,
  type RankCharacterHandle,
  Text,
  XpRing,
} from "@learn-rig/ui";
import { useRef, useState } from "react";
import * as copy from "../../copy/game.js";
import { journeyHeadline, ringProgress } from "./journey-model.js";
export function JourneyHero({ summary }: { summary: ProgressSummary }) {
  const { rank, nextRank, xp, level, toNextLevel } = journeyHeadline(summary);
  const name = copy.rankNames[rank];
  const [cheers, setCheers] = useState(0);
  const plant = useRef<RankCharacterHandle>(null);
  return (
    <Card className="items-center rounded-3xl px-6 sm:flex-row lg:gap-12 lg:px-10">
      <div className="grid w-52 max-w-full shrink-0 justify-items-center gap-2">
        <button
          type="button"
          className="relative w-full cursor-pointer rounded-full focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={copy.cheer(name)}
          onClick={() => {
            plant.current?.play();
            setCheers((n) => n + 1);
          }}
        >
          <XpRing
            value={ringProgress(summary)}
            label={copy.ringName(
              level,
              xp - summary.levelStartXp,
              summary.nextLevelXp - summary.levelStartXp,
            )}
          >
            <RankCharacter ref={plant} stage={rank} size="lg" motion="auto" />
          </XpRing>
          {cheers > 0 && <span key={cheers} aria-hidden="true" className="lr-sparkles" />}
        </button>
        <Text size="sm" tone="muted" aria-live="polite">
          {cheers ? copy.cheers(cheers) : copy.cheerHint(name)}
        </Text>
      </div>
      <div className="space-y-3">
        <Text tone="muted" className="font-semibold">
          {copy.gameCopy.level} {level}
        </Text>
        <Heading level={1} size="5xl">
          {copy.youreA("")}
          <Highlight tone="mint">{name}</Highlight>
        </Heading>
        <Text size="lg">
          <strong>{copy.xpSoFar(xp)}</strong>{" "}
          <span>
            {nextRank?.atNextLevel
              ? copy.growsInto(toNextLevel, name, copy.rankNames[nextRank.id])
              : copy.toLevel(toNextLevel, level + 1)}
          </span>{" "}
          {nextRank &&
            !nextRank.atNextLevel &&
            copy.growsAt(name, copy.rankNames[nextRank.id], nextRank.atXp)}
        </Text>
        <Text tone="muted">{copy.journeyCopy.earn}</Text>
      </div>
    </Card>
  );
}
