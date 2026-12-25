import { settingsCopy } from "./settings.js";
import { terms } from "./terms.js";
import { wordsCopy } from "./words.js";

/** Registry entry text: a title, a description and other words a learner might type. */
const entry = (title: string, description: string, keywords: string[] = []) => ({
  title,
  description,
  keywords,
});

export const searchCopy = {
  tools: "Course tools",
  toolTitle: (name: string, title: string) => `${name} · ${title}`,
  plan: entry(terms.plan, "See what this course covers, change it and build it.", [
    "Approve",
    "Outline",
    "Sources",
    "Build",
  ]),
  checkLessons: "Mark lessons as checked",
  topic: terms.topic,
  lesson: terms.lesson,
  bridge: "Comparison",
  cheatSheet: "Cheat sheet",
  title: "Search everything",
  inputLabel: "Search",
  placeholder: "Search lessons, topics, pages and words",
  field: "Search lessons, topics and pages",
  searchResults: "Search results",
  searching: "Searching",
  filterLegend: "Show",
  filters: {
    all: "All",
    lessons: "Lessons",
    courses: terms.courses,
    pages: "Pages and actions",
    words: "Words",
  },
  groups: {
    lessons: "Lessons",
    courses: terms.courses,
    pages: "Pages and actions",
    words: wordsCopy.title,
  },
  where: { page: "Page", action: "Action", word: "Word", course: terms.course },
  recent: "Recent searches",
  clearRecent: "Clear",
  tryOne: "Try one of these",
  /** Fixed suggestion chips; each runs as a query. */
  suggestions: ["Review", "Dark", "Streak", "Depth"],
  emptyHint: "Search lessons, courses, settings and what words mean.",
  seeAll: "See all results",
  back: "Back",
  seeAllWords: "See all words",
  command: wordsCopy.command,
  keys: { move: "Move", open: "Open", fromAnywhere: "From anywhere" },
  definition: (term: string) => `What ${term} means`,
  resultCount: (n: number) => `${n} ${n === 1 ? "result" : "results"}`,
  resultsFor: (q: string) => `Results for "${q}"`,
  nothingMatches: (q: string) => `Nothing matches "${q}".`,
  chapters: (n: number) => `${n} ${n === 1 ? "chapter" : "chapters"}`,
  gameOff: "Game elements off",
  gameOn: "Game elements on",
  stepsOneAtATime: "Lessons show one step at a time",
  stepsAllAtOnce: "Lessons show all steps at once",
  undo: terms.undo,
  undoHint: (key: string) => `Press ${key} to undo.`,
  settingFailed: "Could not change that setting. Try again.",
  entries: {
    home: entry(terms.home, "Continue learning and see your courses.", ["Start", "Courses"]),
    review: entry(terms.review, "Questions that are due today.", ["Cards", "Practise", "Due"]),
    stickers: entry(terms.stickerBook, "Your stickers for each topic, on Your journey.", [
      "Stickers",
    ]),
    journey: entry(terms.yourJourney, "Your plant, streak, goals and stickers across courses.", [
      "Rank",
      "Plant",
      "XP",
      "Streak",
      "Level",
      "Stickers",
      "Progress",
    ]),
    activity: entry(terms.activity, "Tasks running for your courses and their results.", [
      "Tasks",
      "History",
    ]),
    settings: entry(settingsCopy.settings, "Theme, game elements and how to explain ideas.", [
      "Preferences",
      "Options",
    ]),
    words: entry(settingsCopy.words, "Plain meanings for the words used here.", [
      "Glossary",
      "Terms",
      "Meaning",
    ]),
    reviewStart: entry("Start review", "Answer the questions that are due now.", [
      "Cards",
      "Practise",
    ]),
    courseCreate: entry("Create a new course", "Get a plan for something you want to learn.", [
      "New",
      "Learn",
      "Research",
      "Plan",
    ]),
    courseAdd: entry("Add a course", "Create one, or add a course folder from your computer.", [
      "New",
      "Folder",
      "Import",
    ]),
    themePaper: entry("Switch to Paper", "Use the light theme.", ["Light", "Day", "Theme"]),
    themeGraphite: entry("Switch to Graphite", "Use the dark theme.", ["Dark", "Night", "Theme"]),
    themeSystem: entry(
      settingsCopy.matchMyComputer,
      "Follow your computer's light or dark setting.",
      ["System", "Auto", "Theme"],
    ),
    gameOff: entry("Turn off game elements", "Hide XP, streaks and goals, and stop motion.", [
      "Calm",
      "Quiet",
      "Motion",
      "Focus",
    ]),
    lessonStep: entry("Show lesson steps one at a time", "Read a lesson step by step.", [
      "Lesson",
      "Step",
      "Reading",
    ]),
    lessonScroll: entry("Show lesson steps all at once", "Scroll through a whole lesson.", [
      "Lesson",
      "Scroll",
      "Reading",
    ]),
    gameOn: entry("Turn on game elements", "Show XP, streaks and goals.", [
      "Game",
      "Streak",
      "XP",
      "Motion",
    ]),
  },
};
export const lessonLabel = (depth: string) => `Lesson · ${depth}`;
