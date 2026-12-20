import { terms } from "./terms.js";
export const dueCount = (count: number, fresh: number) =>
  `${count} ${count === 1 ? "card" : "cards"} due${fresh > 0 ? `, including ${fresh} new` : ""}`;
export const courseDue = (count: number, fresh: number) =>
  `${count} due${fresh > 0 ? ` · ${fresh} new` : ""}`;
export const reviewEstimate = (minutes: number, count: number) =>
  `About ${minutes} min · ${count} ${count === 1 ? "card" : "cards"}`;
export const unavailableCards = (n: number) =>
  `${n} ${n === 1 ? "card is" : "cards are"} waiting for an unavailable course.`;
export const reviewTitle = (title: string) => `Review · ${title}`;
export const cardNumber = (i: number, total: number) => `Card ${i} of ${total}`;
export const cardsDone = (n: number) => `${n} of ${n} cards done`;
export const timeTaken = (ms: number) =>
  ms < 60000 ? "Under a minute" : `${Math.round(ms / 60000)} min`;
export const reviewScores = (rated: number, recalled: number) =>
  `${rated} rated · ${recalled} recalled`;
export const bestCombo = (combo: number, streak: number) =>
  `Best combo ×${combo} · ${streak} in a row`;
export const reviewCopy = {
  again: "Again",
  hard: "Hard",
  good: "Good",
  easy: "Easy",
  ratingPrompt: "How well did you recall it?",
  showAnswer: "Show answer",
  next: "Next",
  reviewComplete: "Review complete",
  reviewProgress: "Review progress",
  finish: "Finish",
  leaveReview: "Leave review",
  reviewFinished: "Review finished",
  cardsRated: "Cards rated",
  recalled: "Recalled",
  timeTaken: "Time taken",
  xpEarned: "XP earned",
  xp: "XP",
  goalComplete: "Goal complete:",
  comboBonus: "Combo bonus +",
  backToReview: "Back to Review",
  streakSaved: "A streak saver kept your streak going on",
  level: terms.level,
  loadingReview: "Loading review",
  review: terms.review,
  reviewCards: "Review cards",
  empty: "Nothing to review today. Continue your course.",
  startReview: "Start review",
  readNext: "Read next",
};
