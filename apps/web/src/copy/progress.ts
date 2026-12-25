import { buildCopy } from "./build.js";
import { createCopy } from "./create.js";

const { reasons } = createCopy;
const { unwritten } = buildCopy;

/** Why something wasn't done, by the code in its log. */
const failures: Readonly<Record<string, string>> = {
  agent_missing: reasons.agent_missing,
  agent_unsupported: reasons.agent_unsupported,
  auth_required: reasons.auth_required,
  usage_limited: reasons.usage_limited,
  spending_limit: "It stopped at your spending limit.",
  gates: "It didn't pass the checks, so nothing was saved.",
  budget_exceeded: unwritten.budget,
  max_turns: unwritten.budget,
  source_missing: unwritten.source,
  needs_lessons: unwritten.earlier_lesson,
  timeout: "It took too long.",
  repeated_failures: "Several lessons in a row couldn't be written, so the task stopped.",
  aborted: "It was stopped before it finished.",
};

/** The text for a code; undefined for one that says nothing to a learner. */
export const failureText = (code: string | undefined): string | undefined =>
  code !== undefined && Object.hasOwn(failures, code) ? failures[code] : undefined;

/** The page of a task: one page for every kind. */
export const progressCopy = {
  back: (to: string) => `Back to ${to}`,
  home: "Home",
  steps: "Steps",
  noSteps: "The first step will show here.",
  noStepsRecorded: "This task had no steps.",
  done: (done: number, total: number) => `${done} of ${total} done`,
  tries: (n: number) => `${n} tries`,
  /** Work and waiting are separate: lessons written at the same time can add up to more. */
  work: (work: string) => `${work} of work`,
  workAndWait: (work: string, wait: string) => `${work} of work · waited ${wait}`,
  someFailure: "Something went wrong. The technical details say more.",

  openLesson: "Open lesson",
  sourcesUsed: "Sources used",
  pagesOpened: "Other pages it opened",
  pagesRefused: "Pages it couldn't open",
  checksPassed: "Checks passed",
  checksFailed: "Checks failed",
  commit: "Commit",
  problemCode: "Error",
  stepDetails: "Technical details",
  logFailed: "The record of this stage couldn't be read.",
  loadingStep: "Loading what was done",
  nothingRecorded: "Nothing was recorded for this stage.",

  how: "How this runs",
  howHint: "Agent, model, limits and start time",
  agent: "Agent",
  model: "Model",
  notRecorded: "Not recorded",
  notKnownYet: "Known when the agent starts",
  thinking: "Thinking",
  agentDefault: "Agent's default",
  atOnce: "Lessons at once",
  limit: "Your spending limit",
  limitEach: "Your spending limit for each lesson",
  started: "Started",
  startedFrom: "Started from",
  fromApp: "The app",
  fromTerminal: "The command line",
  readingModels: "Reading the records of each stage",

  files: "Files changed",
  filesHint: "What this task wrote, line by line",
  technical: "Technical details",
  technicalHint: "Terminal, command and task id",
  command: "The same on the command line",
  taskId: "Task id",
  exitCode: "Exit code",
  waitsForAnswer:
    "This task is waiting for an answer. Read the question in the terminal below, then type your answer there.",
  undoStage: "Undo this stage",
  undoStageTitle: "Undo this stage?",
  keepStage: "Keep this stage",
};
