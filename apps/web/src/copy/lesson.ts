import { terms } from "./terms.js";
export const loadingDepth = (label: string) => `Loading ${label}`;
export const missingDepth = (label: string) => `${label} isn't written yet.`;
export const stepTitle = (n: number, name: string) => `Step ${n} · ${name}`;
export const deeperLink = (label: string) => `Go deeper · ${label}`;
export const lessonTitle = (title: string, depth?: string) =>
  [title, depth, "Learn"].filter(Boolean).join(" · ");
export const lessonCopy = {
  chooseComparison: "Choose a comparison above to see how these ideas connect.",
  noComparison: "This topic has no comparison.",
  comparison: "Comparison",
  reported: "Reported",
  notStated: "Not stated",
  cheatSheet: "Cheat sheet",
  cheatSheetHint: "Key terms and reminders from this lesson.",
  nextTopic: "Next topic:",
  problemsInThisLesson: "Problems in this lesson (",
  continueToQuestions: "Continue to questions",
  finishLesson: "Finish lesson",
  course: terms.course,
  sources: terms.sources,
  home: terms.home,
  openChallenges: "Open challenges",
  prerequisites: "Prerequisites",
  unlocks: "Unlocks",
  removedFromTheCourse: terms.removedFromCourse,
  courseUnavailable: "Course unavailable",
  lesson: terms.lesson,
  loadingTopic: "Loading topic",
  lessonNotFound: "Lesson not found",
  reload: "Reload",
  diagram: "Diagram",
  drawingDiagram: "Drawing diagram",
  diagramFailed: "This diagram could not be drawn.",
  showSource: "Show source",
  familiarIdea: "Familiar idea",
  concept: "Concept",
  unsupported: "This version of the app can't show this content.",
};
