import type { JobProblemCode, WorkAction } from "@learn-rig/contract";
import { activityCopy } from "./activity.js";
import { fallback } from "./errors.js";

const { model } = activityCopy;
const sourceGone = "One of these sources is no longer set up. Choose again.";
const noCourse = "No course was created.";
const kept = "The topics and the sources found so far are saved.";

/** Why a task ended early. Page problems and the Git names add something below the text. */
const reasons = {
  agent_missing:
    "Your coding agent wasn't found. Install it, check that it starts in a terminal, then try again.",
  agent_unsupported:
    "This version of your coding agent isn't supported. Update it, then try again.",
  auth_required: "Your coding agent isn't signed in. Sign in from a terminal, then try again.",
  usage_limited: "You've reached your plan's usage limit. Try again later.",
  budget_exceeded: "The spending limit was reached. Raise it under Advanced, then try again.",
  timeout: "Research took too long. Try again.",
  git_missing: "Git wasn't found. Install it, then try again.",
  git_old: "Your version of Git is too old. Update it to 2.30 or newer, then try again.",
  git_identity: "Git needs your name and email. Set them on the command line, then try again.",
  git_consent:
    "This course needs its own Git folder. Tick the Git box in the form, then try again.",
  folder_taken: "There is already a folder with this name. Choose another short name.",
  folder_failed:
    "The course folder couldn't be made. Check your free space and that you can save files there.",
  source_missing: "One of your sources is no longer set up. Choose again in the form.",
  page_unreadable: "These pages can't be read. Remove them, or try others.",
} satisfies Partial<Record<JobProblemCode, string>> & Record<string, string>;

const planning: Record<WorkAction, string> = {
  reading: "Reading sources for your plan",
  writing: "Writing your plan",
  checking: "Checking your plan",
  retrying: "Trying the plan again",
  saving: "Saving your plan",
};

export const createCopy = {
  title: "Create a new course",
  intro:
    "Say what you want to learn. The app looks for good sources on the web, then shows you a plan. No lessons are written until you approve it.",
  privacy: "Your answers may be used in web searches. Leave out anything private.",
  topic: "What do you want to learn?",
  topicHint: "For example: brewing green tea.",
  goal: "What do you want to be able to do? (optional)",
  prior: "What do you already know about it? (optional)",
  time: "How much time do you have? (optional)",
  timeHint: "For example: two hours a week.",
  compare: "Compare it with something you know (optional)",
  compareHint: "Lessons can then explain new ideas using it.",
  shortName: "Short name",
  shortNameHint: "Names the course folder. Use lowercase letters, digits and hyphens.",
  chooseSources: "Choose sources (optional)",
  ownSources: "Your own sources",
  ownSourcesHint: "These are matched to topics in a separate step that can't use the web.",
  sourceType: { local: "Folder", mcp: "Connected source" },
  noSources: "You haven't added any yet. You can use a folder with your own notes or documents.",
  addSource: {
    title: "Add a folder of your own",
    hint: "Choose a folder with notes or documents for this course. Nothing in it is changed.",
    warningTitle: "AI can read everything in this folder",
    warning:
      "Your AI agent can open every file in it, also in the folders inside it, and sends what it reads to the company that runs it. Don't choose a folder with anything personal, sensitive or confidential, such as passwords, bank or health documents, or private work files.",
    choose: "Choose folder",
    cancel: "Cancel",
    add: "Add folder",
    added: (name: string) => `${name} was added and ticked.`,
  },
  preferSites: "Sites to prefer",
  avoidSites: "Sites to avoid",
  startPages: "Pages to start from",
  onePerLine: "One per line.",
  advanced: "Advanced",
  model,
  limit: "Spending limit for the whole task, in dollars",
  limitHint: "Leave this empty for no overall limit.",
  git: "Keep this course's history with Git",
  gitHint:
    "This makes a Git folder inside the course folder, so changes can be undone. Nothing outside the course folder changes.",
  usage: "This runs your coding agent and uses your plan's allowance.",
  start: "Start research",
  starting: "Starting…",
  loading: "Loading the form",
  error: {
    topicEmpty: "Say what you want to learn.",
    tooLong: (max: number) => `Use at most ${max} characters.`,
    id: "Use lowercase letters and digits joined by hyphens.",
    idReserved: "This name can't be used for a folder. Choose another.",
    idTaken: "You already have a course or folder with this name. Choose another.",
    site: (value: string) => `“${value}” isn't a site. Use a name like docs.example.com.`,
    siteBoth: (value: string) =>
      `“${value}” is also a site to use. Take it out of one of the lists.`,
    page: (value: string) =>
      `“${value}” isn't a page the app can open. Use a full address that starts with https.`,
    tooMany: (max: number) => `Use at most ${max}.`,
    model: "This isn't a model name. Check it, or leave this empty.",
    limit: "Enter an amount above 0.",
    limitTooHigh: (max: number) => `Use at most ${max}.`,
    git: "Tick this box to create the course. Without it, changes can't be saved or undone.",
    sourceGone,
  },
  library: {
    title: "We can't find the folder for your courses",
    text: "It may be on a drive that isn't connected. Connect it, then try again.",
    folder: "Folder",
    tryAgain: "Try again",
  },
  creating: (name: string) => `Creating ${name}`,
  canLeave: "You can leave this page. Research goes on while the app stays open.",
  stages: "Research",
  stage: {
    topics: "Plan the topics",
    sources: "Find sources for each topic",
    notes: "Match your own sources",
  },
  chapters: (done: number, total: number) => `${done} of ${total} chapters`,
  planning,
  stop: "Stop research",
  ready: "Your plan is ready.",
  readyTitle: "Your plan is ready",
  readyHint: "Check it, change what you like, then approve it.",
  openPlan: "Open the plan",
  backToForm: "Back to the form",
  chaptersFailed: (n: number) => `${n} ${n === 1 ? "chapter needs" : "chapters need"} sources`,
  chaptersFailedHint:
    "The rest of the plan is saved. Try these chapters again, or open the plan and add pages yourself.",
  tryChapters: "Try these chapters again",
  stopped: "Research stopped",
  interrupted: "Research was interrupted",
  interruptedNoCourse: "The app closed before the plan was ready.",
  interruptedKept: "The app closed before research finished.",
  failedNoCourse: "The course couldn't be created",
  failedKept: "Research didn't finish",
  noCourse,
  kept,
  draftKept: "Your answers are still in the form.",
  reasons,
};

/** The text for a reason code. An unknown one gets the general text, never the raw message. */
export function reasonText(code: string | undefined): string {
  return code !== undefined && Object.hasOwn(reasons, code)
    ? reasons[code as keyof typeof reasons]
    : fallback;
}
