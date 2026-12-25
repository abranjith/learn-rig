import { PROGRESS_RULES } from "../lib/progress.js";
import { cli } from "./cli.js";
import { mastery } from "./mastery.js";
import { terms } from "./terms.js";
export interface GlossaryEntry {
  id: string;
  term: string;
  meaning: string;
  cli?: string;
  aliases?: string[];
}
export const glossary: readonly GlossaryEntry[] = [
  { id: "activity", term: terms.activity, meaning: "Where you can see tasks and their results." },
  {
    id: "add-comparison",
    term: terms.addComparison,
    meaning: "Explain ideas using something familiar.",
  },
  {
    id: "add-challenges",
    term: terms.addChallenges,
    meaning: "Create more problems for a chapter.",
  },
  { id: "add-practice", term: terms.addPractice, meaning: "Create more questions for a lesson." },
  { id: "checked", term: mastery.checked, meaning: "You have answered a question." },
  {
    id: "beat-your-best",
    term: terms.beatYourBest,
    meaning: "Answer a lesson's questions again to top your best score.",
  },
  {
    id: "build",
    term: terms.build,
    meaning: "Writing the lessons and challenges in a plan, stage by stage.",
    cli: cli.build,
  },
  {
    id: "challenge",
    term: terms.challenge,
    meaning: "A chance to use what you learned to solve a problem.",
    cli: cli.challenge,
  },
  {
    id: "challenges",
    term: terms.challenges,
    meaning: "Where you can try problems from each chapter.",
  },
  {
    id: "changes-to-course",
    term: terms.changesToCourse,
    meaning: "A plan for new, deeper or removed topics. Nothing changes until you approve it.",
  },
  { id: "chapter", term: terms.chapter, meaning: "A group of related topics.", cli: cli.chapter },
  {
    id: "refresh",
    term: terms.refresh,
    meaning: "Look for changes in the material behind a lesson, then choose what to rewrite.",
  },
  {
    id: "check-yourself",
    term: terms.checkYourself,
    meaning: "Questions to practise what you just read.",
  },
  {
    id: "checked-by-person",
    term: terms.checkedByPerson,
    meaning: "Someone has read and checked this lesson.",
  },
  { id: "coach", term: terms.coach, meaning: "Your guide through the course." },
  {
    id: "compare-with",
    term: terms.compareWith(""),
    meaning: "Connect a new idea to something familiar.",
  },
  {
    id: "course",
    term: terms.course,
    meaning: "A set of lessons you can study together.",
    cli: cli.course,
  },
  {
    id: "course-tools",
    term: "Course tools",
    meaning: "Where you open the plan, write more lessons and check reports.",
    cli: cli.tools,
  },
  { id: "courses", term: terms.courses, meaning: "All the courses you can open." },
  {
    id: "depth",
    term: terms.depth,
    meaning: "How much detail a lesson covers. Switch depth at the top of a lesson.",
    cli: cli.depth,
  },
  {
    id: "explain-with",
    term: terms.explainWith,
    meaning: "Choose how to explain new ideas.",
    cli: cli.explainWith,
  },
  {
    id: "explore-to-reveal",
    term: terms.exploreToReveal,
    meaning: "Open nearby topics to discover more.",
  },
  { id: "game-elements", term: terms.gameElements, meaning: "Optional rewards and motion." },
  { id: "go-deeper", term: terms.goDeeper, meaning: "Explore a topic in more detail." },
  { id: "hidden-topic", term: terms.hiddenTopic, meaning: "A topic you have yet to discover." },
  { id: "home", term: terms.home, meaning: "Where you find and add courses." },
  { id: "keep", term: terms.keep, meaning: "Accept the changes." },
  {
    id: "left-out",
    term: terms.leftOut,
    meaning: "What the agent decided not to cover, with the reason.",
  },
  { id: "lesson", term: terms.lesson, meaning: "A topic at one depth.", cli: cli.lesson },
  {
    id: "level",
    term: terms.level,
    meaning: "Rises as you earn XP. Every few levels your plant grows.",
  },
  { id: "applied", term: mastery.applied, meaning: "You used the idea in a challenge." },
  { id: "unseen", term: mastery.unseen, meaning: "You have yet to read this topic." },
  {
    id: "not-checked-yet",
    term: terms.notCheckedYet,
    meaning: "Nobody has checked this lesson yet.",
  },
  { id: "plain-words", term: terms.plainWords, meaning: "Read without comparisons." },
  {
    id: "plan",
    term: terms.plan,
    meaning: "What a course will cover, the sources it will use and the order it is written in.",
    cli: cli.plan,
  },
  {
    id: "plan-approved",
    term: terms.planApproved,
    meaning: "You approved the plan, so its lessons can be written.",
  },
  {
    id: "plan-ready",
    term: terms.planReady,
    meaning: "Check the plan before its lessons are written.",
  },
  {
    id: "practise-again",
    term: terms.practiseAgain,
    meaning: "Try questions from one lesson again. With game elements on, it's Beat your best.",
  },
  {
    id: "preview",
    term: terms.preview,
    meaning: "See what a task would do without changing your course.",
    cli: cli.preview,
  },
  {
    id: "quick-guess",
    term: terms.quickGuess,
    meaning: "A prediction just for you. It has no grade.",
  },
  {
    id: "rank",
    term: terms.rank,
    meaning: "Your plant's stage. It grows from Seed to Grove as your level rises.",
  },
  { id: "studied", term: mastery.studied, meaning: "You have read a lesson." },
  { id: "retained", term: mastery.retained, meaning: "You recalled the idea during review." },
  {
    id: "removed-from-course",
    term: terms.removedFromCourse,
    meaning: "A topic that is no longer part of your course.",
  },
  {
    id: "report-problem",
    term: terms.reportProblem,
    meaning: "Mark something that needs attention.",
  },
  { id: "review", term: terms.review, meaning: "Practise questions again to help you remember." },
  {
    id: "review-changes",
    term: terms.reviewChanges,
    meaning: "Check what a task changed in your course.",
  },
  { id: "sample-course", term: terms.sampleCourse, meaning: "A short course you can try." },
  {
    id: "site-request",
    term: terms.siteRequest,
    meaning: "A website a lesson needed but wasn't allowed to read.",
  },
  { id: "sources", term: terms.sources, meaning: "Where the information in a lesson comes from." },
  {
    id: "stage",
    term: terms.part,
    meaning: "A group of lessons or practice that is written together.",
    cli: cli.stage,
  },
  {
    id: "step",
    term: terms.step,
    meaning:
      "One part of a lesson. Lessons show all their steps at once, or one at a time if you choose that in Settings.",
  },
  {
    id: "sticker-book",
    term: terms.stickerBook,
    meaning: "Your stickers for each topic, on Your journey.",
  },
  {
    id: "streak-saver",
    term: terms.streakSaver,
    meaning: `Keeps your streak going when you miss a day. You earn one every ${PROGRESS_RULES.freezeEveryDays} days in a row.`,
  },
  { id: "streak-savers", term: terms.streakSavers, meaning: "Each one covers a missed day." },
  {
    id: "task",
    term: terms.task,
    meaning: "Work running on your computer for a course.",
    cli: cli.task,
  },
  {
    id: "think-of-it-like",
    term: terms.thinkOfItLike,
    meaning: "A familiar example that helps explain a new idea.",
  },
  {
    id: "todays-goals",
    term: terms.todaysGoals,
    meaning: "Small learning activities to try today.",
  },
  {
    id: "topic",
    term: terms.topic,
    meaning: "One idea you can explore at different depths.",
    cli: cli.topic,
  },
  { id: "undo", term: terms.undo, meaning: "Reverse the changes." },
  {
    id: "where-this-breaks",
    term: terms.whereThisBreaks,
    meaning: "The point where an example stops fitting.",
  },
  { id: "sources-hint", term: terms.sourcesHint, meaning: "The documents behind a lesson." },
  { id: "write-next", term: terms.writeNext, meaning: "Create the next group of lessons." },
  {
    id: "your-journey",
    term: terms.yourJourney,
    meaning: "Your rank, streak, goals, stickers and challenges in one place.",
  },
];
