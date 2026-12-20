import { terms } from "./terms.js";

export const goals = {
  read: (n: number) => (n === 1 ? "Read a lesson" : `Read ${n} lessons`),
  correct: (n: number) =>
    n === 1 ? "Answer one question correctly" : `Answer ${n} questions correctly`,
  layers: (n: number) =>
    n === 1 ? "Answer questions on one lesson" : `Answer questions on ${n} lessons`,
  review_run: () => "Finish a review",
  recall: (n: number) => (n === 1 ? "Recall one review card" : `Recall ${n} review cards`),
  combo: (n: number) => `Reach a ×${n} combo`,
};
export const goalComplete = (title: string, xp: number) => `Goal complete: ${title} · +${xp} XP`;
export const levelProgress = (level: number) => `Level ${level} progress`;
export const dayCount = (days: number) => `${days} ${days === 1 ? "day" : "days"}`;
export const masteryName = (title: string) => `${title} mastery`;
export const stickerTotal = (count: number, total: number) => `${count} of ${total} collected`;
export const stickerTiers = { bronze: "Bronze", silver: "Silver", gold: "Gold", foil: "Foil" };
export const tierCounts = (b: number, s: number, g: number, f: number) =>
  `Bronze ${b} · Silver ${s} · Gold ${g} · Foil ${f}`;
export const courseProgress = (items: number, topics: number) =>
  `${items} ${items === 1 ? "review item" : "review items"} · ${topics} ${topics === 1 ? "topic" : "topics"}`;
export const gameCopy = {
  stickerBook: terms.stickerBook,
  backToCourse: "Back to course",
  enableGame: "Turn on Game elements in Settings to see your sticker book.",
  courseUnavailable: "Course unavailable.",
  loadingYourJourney: "Loading your journey",
  yourJourney: terms.yourJourney,
  level: terms.level,
  xpToLevel: "XP to level",
  xp: "XP",
  streakSavers: terms.streakSavers,
  streak: "Streak",
  bestStreak: "Best streak",
  bestStreakText: "Best streak:",
  courses: terms.courses,
  noCourses: "Add a course from Home to get started.",
};
