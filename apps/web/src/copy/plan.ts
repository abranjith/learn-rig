import { terms } from "./terms.js";

type Name = string | number;
const plural = (n: Name, one: string) => `${n} ${one}${Number(n) === 1 ? "" : "s"}`;
const allowance = "This uses your agent plan's allowance.";
const takesMinutes = "This can take several minutes. You can leave this page.";
const tryAgainOrDescribe = "Try again, or describe the change differently.";

export const planCopy = {
  page: "Plan",
  viewPlan: "View plan",
  openPlan: "Open the plan",
  heading: (title: Name) => `Plan for ${title}`,
  loading: "Loading the plan",
  loadFailed: "The plan could not be loaded.",
  tryAgain: "Try again",
  state: {
    draft: "Draft",
    building: "Building",
    waiting: "Waiting",
    changes: "Changes to review",
    ready: "Approved",
    partial: "Approved",
    complete: "Complete",
  },
  hint: {
    draft: "Check what this course will cover. You can change anything before you approve it.",
    approved:
      "You approved this plan. You can still change its sites, its pages and any part that hasn't started.",
    complete: "Every part of this plan is written.",
  },
  size: (chapters: Name, topics: Name, parts: Name, lessons: Name) =>
    [
      plural(chapters, "chapter"),
      plural(topics, "topic"),
      plural(parts, "part"),
      plural(lessons, "lesson"),
    ].join(" · "),
  goToApproval: "Go to approval",

  chapters: "Chapters",
  chapterHint: (topics: Name, depths: Name) =>
    [plural(topics, "topic"), ...(depths === "" ? [] : [depths])].join(" · "),
  noLesson: "No lesson of its own",
  depths: (labels: Name) => `Depths: ${labels}`,
  noTopics: "This plan has no topics yet. Ask for changes to add some.",

  why: (reason: Name) => `Why: ${reason}`,
  updated: (month: Name) => `Updated ${month}`,
  opened: (date: Name) => `Opened ${date}`,
  thin: "This page has little text, so it doesn't count as a source.",
  forComparison: "This is for a comparison, so it doesn't count as a source.",

  attention: "Needs your attention",
  noSource: (topic: Name) => `${topic} has no source yet.`,
  oneSource: (topic: Name) => `${topic} has only one source.`,
  question: (question: Name) => `The agent asks: ${question}`,
  answer: "Answer",
  answerTo: (question: Name) => `Answer to "${question}": `,
  showMore: (n: Name) => `Show ${n} more`,
  noSources: "No sources planned yet",
  noSourcesHint:
    "This course was made without researched sources. You can find some now, or build it with the sites it may already read.",
  findSources: "Find sources",
  findSourcesHint: `The agent searches the web for each chapter. ${allowance}`,

  leftOut: terms.leftOut,
  leftOutHint: "What the agent decided not to cover, and why.",

  sites: "Sites this course may read",
  sitesHint: "Lessons can read any page on these sites and nothing else.",
  sitesHintPrivate:
    "This course also uses your own files or tools, so lessons read only the pages listed in this plan.",
  usedBy: (n: Name) => `Used by ${plural(n, "topic")}`,
  waitingSite: "Waiting for your approval",
  blockedSites: "Blocked sites",
  requestedSites: "Sites that lessons asked for",
  needsIt: (topic: Name, reason: Name) => `${topic} needs it: ${reason}`,
  noSites: "This plan uses no websites.",
  siteCited: (lessons: Name) =>
    `Lessons already use this site: ${lessons}. Rewrite them before you block it.`,
  andMore: (names: Name, n: Name) => `${names} and ${n} more`,

  buildOrder: "Build order",
  buildOrderHint: "Lessons are written in this order, one part at a time.",
  part: (n: Name, title: Name) => `Part ${n} · ${title}`,
  partLessons: (n: Name) => plural(n, "lesson"),
  partProgress: (done: Name, total: Name) => `${done} of ${plural(total, "lesson")} written`,

  change: (name: Name) => `Change ${name}`,
  changePart: (n: Name) => `Change part ${n}`,
  moveUp: "Move up",
  moveDown: "Move down",
  addPage: "Add a page",
  addPageButton: "Add page",
  addPageFor: (topic: Name) => `Add a page for ${topic}`,
  pageAddress: "Page address",
  pageHint:
    "Use an address that starts with https. We open the page first to check it can be read.",
  pageInvalid: "Enter a full address that starts with https.",
  removeTopic: "Remove topic",
  removeChapter: "Remove chapter",
  removePart: "Remove part",
  leaveOut: (depth: Name) => `Leave out ${depth}`,
  remove: "Remove",
  removeSource: (source: Name) => `Remove ${source}`,
  block: "Block",
  blockSite: (site: Name) => `Block ${site}`,
  allow: "Allow",
  allowSite: (site: Name) => `Allow ${site}`,
  addThisPage: (page: Name) => `Add ${page}`,
  cancel: "Cancel",

  status: {
    saving: "Saving your change…",
    openingPage: "Opening the page…",
    saved: "Plan updated.",
    undoing: "Undoing your change…",
    undone: "Your change was undone.",
    undoRefused: "This change can't be undone, because the plan changed after it.",
    updating: `The agent is updating the plan. ${takesMinutes}`,
    updated: "The plan was updated. Check it before you approve.",
    changesReady: "The changes are ready for you to review.",
    updateFailed: `The plan could not be updated. It is as it was. ${tryAgainOrDescribe}`,
    approving: "Approving the changes…",
    approved: "Changes approved. Continue building to write the new lessons.",
    approveFailed: "The changes could not be approved. Nothing was changed.",
    finding: `Finding sources, chapter by chapter. ${takesMinutes}`,
    found: "Sources added. Check them before you continue.",
    foundSome: "Sources added, but some topics still need one. See what needs your attention.",
    findFailed: "Sources could not be found this time. Try again, or add pages yourself.",
  },
  failure: {
    siteCited: "That site stays, because written lessons use it.",
    pageUnreadable:
      "That page could not be read, so it wasn't added. Try another page about the same topic.",
    pageDuplicate: "That page is already in the plan for this topic.",
    siteBlocked: "That page is on a blocked site. Allow the site first, or try another page.",
    changed: "The plan changed in the meantime. Check it and try again.",
    partStarted: "That part has already started, so it stays in the plan.",
    order:
      "The build order stays as it was, because each part builds on the lessons before it. Try another order.",
    other: "Your change wasn't saved. The plan is as it was.",
  },
  undo: terms.undo,
  openTask: "Open task",

  askForChanges: "Ask for changes",
  askHint: `Describe what to add, drop or do differently. The agent researches it and updates the plan. ${allowance}`,
  whatShouldChange: "What should change?",
  sendRequest: "Send request",

  changesReady: "Changes ready for your review",
  changesHint: "Nothing changes in the course until you approve.",
  approveChanges: "Approve changes",
  added: (topic: Name, chapter: Name) => `Add “${topic}” to ${chapter}`,
  removed: (topic: Name) => `Remove “${topic}”`,
  renamed: (before: Name, after: Name) => `Rename “${before}” to “${after}”`,
  renamedAddress: (topic: Name) => `Change the web address of “${topic}”`,
  moved: (topic: Name, chapter: Name) => `Move “${topic}” to ${chapter}`,
  reordered: (chapter: Name) => `Change the order of topics in ${chapter}`,
  requires: (topic: Name) => `Change what to learn before “${topic}”`,
  allowSites: (sites: Name, n: Name) =>
    `Allow ${Number(n) === 1 ? "1 new site" : `${n} new sites`}: ${sites}`,

  approval: "Approve and build",
  approveAndBuild: "Approve and build",
  buildCourse: "Build this course",
  continueBuilding: "Continue building",
  nextStep: "Next step",
  advanced: "Advanced",
  spendingLimit: "Spending limit in dollars (optional)",
  spendingHint: "Building stops when it reaches this limit. You can continue later.",
  spendingInvalid: "Enter an amount above 0, or leave it empty.",
  cost: (lessons: Name, parts: Name) =>
    `This writes ${Number(lessons) === 0 ? "" : `${plural(lessons, "lesson")} in `}${plural(parts, "part")} and uses your agent plan's allowance. Finished lessons are kept if you stop.`,
  blockedByTopics: (n: Name) =>
    `${plural(n, "topic")} ${Number(n) === 1 ? "has" : "have"} no source. Add a page or remove ${Number(n) === 1 ? "it" : "them"} before you approve.`,
  blocked: "This plan can't be approved yet. See what needs your attention above.",
  git: "Keep this course's history in Git",
  gitHint:
    "This creates a Git folder inside the course folder, so changes can be undone. It is needed to change or build the course.",
  courseReady: "Your course is ready.",
  openCourse: "Open the course",
};
