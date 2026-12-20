import { terms } from "./terms.js";
export const SESSION_EXPIRED = "Session expired.";
export const shell = { openLink: "Open the link printed by" };
export const shellCopy = {
  retry: "Retry",
  somethingWentWrong: "Something went wrong",
  reload: "Reload",
  learnRig: "Learn",
  mainNavigation: "Main navigation",
  library: terms.home,
  jobs: terms.activity,
  settings: "Settings",
  search: "Search",
  ctrlK: "Ctrl K",
  today: terms.review,
  profile: terms.yourJourney,
  home: terms.home,
  review: terms.review,
  reviewDue: (n: number) => `${terms.review}, ${n} due`,
  settingsAndMore: "Settings and more",
  activity: terms.activity,
  words: "What words mean",
  theme: "Theme",
  paper: "Paper",
  graphite: "Graphite",
  matchMyComputer: "Match my computer",
  yourJourney: terms.yourJourney,
  journeyStreak: (rank: string, days: number) =>
    `${terms.yourJourney}: ${rank}, ${days === 1 ? "1-day streak" : `${days}-day streak`}`,
  readToday: "Read today to keep it",
  loadingPage: "Loading page",
  pageNotFound: "Page not found",
};
