import { terms } from "./terms.js";
export const challengeTitle = (title: string) => `Challenge: ${title}`;
export const chapterTitle = (title: string) => `Chapter · ${title}`;
export const depthState = (state?: string) =>
  state === "draft"
    ? terms.notCheckedYet
    : state === "reviewed"
      ? terms.checkedByPerson
      : "Not written yet";
export const problemCount = (count: number) => `Problems (${count})`;
export const phaseState = {
  done: "Done",
  partial: "In progress",
  pending: "Ready",
  waiting: "Waiting",
  unsupported: "Unavailable",
};
export const partProgress = (done: number, total: number) => `${done} of ${total} complete`;
export const stepName = (id: string | number) => `Step ${id}`;
export const rowName = (id: string | number) => `Comparison ${id}`;
export const questionName = (id: string) => `Question · ${id}`;
export const commandHint = "For details, run";
export const unchanged = " The course is unchanged.";
export const unknownCode = "Unknown";
export const courseCopy = {
  outlineReady: terms.outlineReady,
  reviewChanges: terms.reviewChanges,
  approveHint: "Review the outline in Topics, then approve it or request changes.",
  approveOutline: "Approve outline",
  explainWith: terms.explainWith,
  plainWords: terms.plainWords,
  comparisonUnavailable: "This comparison is no longer available for this course.",
  incorrect: "Incorrect",
  outdated: "Outdated",
  unclear: "Unclear",
  sourceMismatch: "Source mismatch",
  other: "Other",
  reports: "Reports (",
  dismiss: "Dismiss",
  loadingTask: "Loading task",
  exitCode: "Exit code",
  openTask: "Open task",
  cancel: "Cancel",
  nextPart: "Next part",
  changeOutline: "Change outline",
  changeTheOutline: "Change the outline",
  costHint: "This runs the configured agent and may cost money.",
  whatShouldChange: "What should change?",
  requestChanges: "Request changes",
  invalidFiles: "Some of this course's files are invalid.",
  incompatible: "This course needs a different version of the app.",
  missingFolder: "The course folder could not be found.",
  unregistered: "This course was removed from Home.",
  loadingCourse: "Loading course",
  courseNotFound: "Course not found",
  home: terms.home,
  mapFailed: "The map could not be drawn. Use the topic list below.",
  courseViews: "Course views",
  map: "Map",
  topics: "Topics",
  loadingMap: "Loading map",
  showRemovedTopics: "Show removed topics",
};
