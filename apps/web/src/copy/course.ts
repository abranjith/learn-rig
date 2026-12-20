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
  tools: "Course tools",
  openTools: "Open course tools",
  wrong: "See what's wrong",
  changes: "Changes ready for your review",
  review: "Review the outline",
  reviewHint: "Check the topics before writing more lessons.",
  view: "View",
  list: "List",
  more: "More in this course",
  about: "About this course",
  aboutHint: "Sources, versions and course tools",
  required: "Every step links to where it came from.",
  optional: "Lessons list their sources where they have them.",
  topicsRead: (read: number, total: number) => `${read} of ${total} topics read`,
  passed: (n: number, m: number) => `${n} of ${m} challenges passed`,
  graded: (n: number, m: number, name: string) => `${n} of ${m} passed · graded by Coach ${name}`,
  stickers: (n: number) => `${n} ${n === 1 ? "sticker" : "stickers"} collected`,
  checked: (r: number, w: number) =>
    `${r} ${r === 1 ? "lesson" : "lessons"} checked by a person, ${w - r} not checked yet.`,
  depths: (labels: string) => `Depths in this course: ${labels}`,
  version: (v: string) => `Course format version ${v}`,
  issues: (n: number, m: number) =>
    `${n} ${n === 1 ? "report" : "reports"} and ${m} ${m === 1 ? "problem" : "problems"} to look at`,
  comparison: (label?: string) =>
    label
      ? `Lessons now add notes that compare each idea with ${label}.`
      : "Lessons now use plain words only.",
  outlineReady: terms.outlineReady,
  reviewChanges: terms.reviewChanges,
  approveHint: "Review the outline below, then approve it or ask for changes.",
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
