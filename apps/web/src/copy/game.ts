import { PROGRESS_RULES } from "../lib/progress.js";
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
  courseUnavailable: "Course unavailable.",
  loadingYourJourney: "Loading your journey",
  yourJourney: terms.yourJourney,
  level: terms.level,
  xp: "XP",
  streakSavers: terms.streakSavers,
  streak: "Streak",
  bestStreak: "Best streak",
  courses: terms.courses,
  noCourses: "Add a course from Home to get started.",
};

const number = new Intl.NumberFormat("en").format;
export const rankNames = {
  seed: "Seed",
  sprout: "Sprout",
  sapling: "Sapling",
  bloom: "Bloom",
  grove: "Grove",
};
export const youreA = (rank: string) => `You're a ${rank}`;
export const xpSoFar = (xp: number) => `${number(xp)} XP so far.`;
export const growsInto = (n: number, from: string, to: string) =>
  `${number(n)} XP more and your ${from} becomes a ${to}.`;
export const toLevel = (n: number, level: number) =>
  `${number(n)} XP more to level ${number(level)}.`;
export const growsAt = (from: string, to: string, xp: number) =>
  `Your ${from} becomes a ${to} at ${number(xp)} XP.`;
export const fromXp = (xp: number) => `From ${number(xp)} XP`;
export const youAreHere = "You are here";

export const cheer = (rank: string) => `Cheer your ${rank} on`;
export const cheerHint = (rank: string) => `Tap your ${rank} to cheer it on`;
export const cheers = (n: number) => number(n) + (n === 1 ? " cheer" : " cheers");
export const ringName = (l: number, n: number, max: number) =>
  `Level ${number(l)}: ${number(n)} of ${number(max)} XP`;
export const wonCount = (n: number, total: number) => `${number(n)} of ${number(total)} won`;
export const bestLabel = (title: string, n: number, total: number) =>
  `${title} · Best: ${number(n)} of ${number(total)}`;
export const journeyCopy = {
  growth: "How your plant grows",
  earn: "Earn XP by answering questions right the first time, finishing reviews, meeting daily goals and winning challenges.",
  daily: "Learn or review once a day.",
  saver: `A saver keeps your streak alive on a day you miss. You earn one every ${PROGRESS_RULES.freezeEveryDays} days in a row.`,
  goals: `${terms.todaysGoals} · +${PROGRESS_RULES.questXp} XP each`,
  resume: "Continue learning",
  challenge: `Your coach grades an answer you write. Win one for +${PROGRESS_RULES.bossPassXp} XP and foil stickers.`,
  noBest: "Answer a lesson's questions, then replay them here to beat your score.",
  quiet: "Prefer it quiet? Turn off game elements in ",
  counting: ". Your progress keeps counting.",
};
const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const states = {
  learned: "you learned",
  saved: "streak saved",
  missed: "missed",
  open: "still open",
  upcoming: "upcoming",
};
export const weekLabels = {
  week: "This week",
  narrow: (i: number) => days[i]?.charAt(0) ?? "?",
  day: (i: number, state: keyof typeof states) =>
    `${days[i] ?? "Day"}: ${states[state] ?? "unknown"}`,
};

export const stickerTitle = (title: string) => `${terms.stickerBook} · ${title}`;
export const emptyStickers = "Add a course from Home to start collecting.";

export const levelUpEyebrow = (level: number) => `Level ${number(level)}`;
export const reachedLevel = (level: number) => `You reached level ${number(level)}`;
export const rankGrew = (from: string, to: string) => `Your ${from} became a ${to}`;
export const toNextLevel = (xp: number, level: number) =>
  `${number(xp)} XP to level ${number(level)}.`;
export const keepGoing = "Keep going";
export const seeYourJourney = "See your journey";
