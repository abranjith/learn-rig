import { type Card, createEmptyCard, fsrs, type Grade, State } from "ts-fsrs";
import type { fsrsStateValues } from "../db/enums.js";

export type FsrsStateName = (typeof fsrsStateValues)[number];
export type ReviewRating = 1 | 2 | 3 | 4;

/** The FSRS columns of `review_item_state`, with times as epoch milliseconds. */
export interface FsrsFields {
  fsrsState: FsrsStateName;
  dueAt: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  lastReviewAt: number | null;
}

const DAY_MS = 86_400_000;
const STATE_NAMES: Readonly<Record<State, FsrsStateName>> = {
  [State.New]: "new",
  [State.Learning]: "learning",
  [State.Review]: "review",
  [State.Relearning]: "relearning",
};
const STATES: Readonly<Record<FsrsStateName, State>> = {
  new: State.New,
  learning: State.Learning,
  review: State.Review,
  relearning: State.Relearning,
};

// Default parameters without fuzz, so a rating always gives the same schedule.
const scheduler = fsrs({ enable_fuzz: false });

export function toCard(fields: FsrsFields): Card {
  return {
    due: new Date(fields.dueAt),
    stability: fields.stability,
    difficulty: fields.difficulty,
    scheduled_days: fields.scheduledDays,
    learning_steps: fields.learningSteps,
    reps: fields.reps,
    lapses: fields.lapses,
    state: STATES[fields.fsrsState],
    ...(fields.lastReviewAt === null ? {} : { last_review: new Date(fields.lastReviewAt) }),
  };
}

export function fromCard(card: Card, elapsedDays: number): FsrsFields {
  return {
    fsrsState: STATE_NAMES[card.state],
    dueAt: card.due.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays,
    scheduledDays: card.scheduled_days,
    learningSteps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    lastReviewAt: card.last_review ? card.last_review.getTime() : null,
  };
}

/** A new card, due at `at`: what a first answer or a new flashcard starts as. */
export function newCardFields(at: number): FsrsFields {
  return fromCard(createEmptyCard(new Date(at)), 0);
}

/** Pure: the card after one rating at `at` (1 Again, 2 Hard, 3 Good, 4 Easy). */
export function applyRating(fields: FsrsFields, rating: ReviewRating, at: number): FsrsFields {
  const elapsed =
    fields.lastReviewAt === null ? 0 : Math.max(0, Math.floor((at - fields.lastReviewAt) / DAY_MS));
  const { card } = scheduler.next(toCard(fields), new Date(at), rating as Grade);
  return fromCard(card, elapsed);
}
