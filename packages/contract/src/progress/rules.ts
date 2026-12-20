/**
 * Shell constants for progress (plan §7). Every derived value is a pure function of the ledger
 * and these numbers, so changing one recomputes history instead of migrating totals.
 */
export const PROGRESS_RULES = {
  /** XP for the first correct answer to a follow-up question. */
  followUpXp: 10,
  /** XP for a review rated Hard, Good or Easy, multiplied by the combo. */
  reviewRecallXp: 1,
  /** XP for a finished review run that has at least one rating. */
  runFinishedXp: 10,
  /** XP for the first passing grade of each boss scenario (FEAT-012). */
  bossPassXp: 50,
  /** The combo cap (FEAT-013 sets combos above 1). */
  maxCombo: 3,
  comboStep: 3,
  freezeEveryDays: 7,
  maxFreezes: 2,
  questXp: 15,
  questsPerDay: 3,
  /** Distinct follow-up questions of one level answered correctly for `checked`. */
  checkedMinCorrect: 2,
  /** Mature review items for `retained`. */
  retainedMinMature: 2,
  /** FSRS stability, in days, at which a review item counts as mature. */
  matureStabilityDays: 21,
  /** New flashcards added to Today per learning day. */
  newFlashcardsPerDay: 20,
  /** Follow-up questions shown after a layer. */
  drawCount: 2,
  replayMinItems: 2,
  /** Estimated review budget and per-card costs. */
  runTargetMinutes: 10,
  cardSeconds: { choice: 30, flashcard: 20 },
  /** XP step of the level curve: level L starts at step · L · (L − 1). */
  levelStepXp: 50,
} as const;

export type ProgressRules = typeof PROGRESS_RULES;

/** The lowest review rating that counts as recalled (Hard). */
export const RECALLED_RATING = 2;
