import { terms } from "./terms.js";
export const loadingDepth = (label: string) => `Loading ${label}`;
export const missingDepth = (label: string) => `${label} isn't written yet.`;
export const stepTitle = (n: number, name: string) => `Step ${n} · ${name}`;
export const deeperLink = (label: string) => `Go deeper · ${label}`;
export const lessonTitle = (title: string, depth?: string) =>
  [title, depth, "Learn"].filter(Boolean).join(" · ");
export const stageLearn = (steps: number) =>
  steps === 1 ? "Learn · 1 step" : `Learn · ${steps} steps`;
export const stageLearnStep = (step: number, steps: number) => `Learn · step ${step} of ${steps}`;
export const sourceCount = (n: number) => (n === 1 ? "1 source" : `${n} sources`);
export const lessonProblemCount = (n: number) => (n === 1 ? "1 problem" : `${n} problems`);
export const fromStep = (n: number) => `From step ${n}`;
export const sourcesFor = (name: string) => `Sources for ${name}`;
export const reportStep = (n: number) => `Report a problem with step ${n}`;
export const sourceLabels = {
  kinds: { web: "Web page", mcp: "Tool", local: "Your files" },
  read: (date: string) => `Read ${date}`,
  sourceFor: (n: number, title: string) => `Source ${n}: ${title}`,
  sourcesForStep: (n: number) => `Sources for step ${n}`,
  showAll: "See all sources",
} as const;
export const lessonCopy = {
  stageGuess: terms.quickGuess,
  stageCheck: terms.checkYourself,
  stageNext: "Next topic",
  courseEnd: "End of the course",
  backToCourseMap: "Back to the course map",
  stepperLabel: "Lesson progress",
  depthSwitcher: "Depth",
  notWrittenYet: "Not written yet. Course tools can add it.",
  learn: "Learn",
  learnMore: "Learn more",
  whereFrom: "Where this comes from",
  whereFromHint: "What this lesson was written from.",
  compareHint: "See these ideas next to something you know.",
  chooseComparison: "Choose a comparison to see how these ideas connect.",
  thinkOfItLike: "Think of it like…",
  thinkOfItLikeHint: "Everyday ideas from this lesson's steps.",
  comparison: "Comparison",
  reported: "Reported",
  notStated: "Not stated",
  cheatSheet: "Cheat sheet",
  cheatSheetHint: "Key terms and reminders from this lesson.",
  nextTopic: "Next topic:",
  problemsInThisLesson: "Problems in this lesson",
  continueToQuestions: "Continue to questions",
  finishLesson: "Finish lesson",
  course: terms.course,
  sources: terms.sources,
  home: terms.home,
  openChallenges: "Open challenges",
  buildsOn: "Builds on",
  leadsTo: "Leads to",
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
