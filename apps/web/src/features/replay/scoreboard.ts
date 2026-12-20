import type { ReplayScore } from "@learn-rig/contract";
import { practiceCopy, scoreOf } from "../../copy/practice.js";

export interface RoundScore {
  readonly correct: number;
  readonly answered: number;
  readonly total: number;
}

export interface ScoreTile {
  readonly id: "best" | "last" | "round";
  readonly label: string;
  readonly value: string;
  readonly emphasis?: "new-best";
}

/** Whether a finished round beats the best, compared as fractions like the server does. */
export function beatsBest(round: RoundScore, best: ReplayScore | null): boolean {
  if (!best || round.answered < round.total || round.total === 0) return false;
  return round.correct * best.total > best.correct * round.total;
}

/** The three tiles of the Beat your best scoreboard. */
export function scoreboard({
  best,
  previous,
  round,
}: {
  best: ReplayScore | null;
  previous: ReplayScore | null;
  round?: RoundScore | undefined;
}): ScoreTile[] {
  const text = (score: ReplayScore | null) =>
    score ? scoreOf(score.correct, score.total) : practiceCopy.noneYet;
  const finished = round !== undefined && round.answered >= round.total;
  return [
    { id: "best", label: practiceCopy.yourBest, value: text(best) },
    { id: "last", label: practiceCopy.lastTime, value: text(previous) },
    {
      id: "round",
      label: practiceCopy.thisRound,
      value:
        round && round.answered > 0
          ? scoreOf(round.correct, finished ? round.total : round.answered)
          : practiceCopy.noneYet,
      ...(round && beatsBest(round, best) ? { emphasis: "new-best" as const } : {}),
    },
  ];
}
