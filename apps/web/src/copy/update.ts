import { terms } from "./terms.js";

type Name = string | number;
const plural = (n: Name, one: string) => `${n} ${one}${Number(n) === 1 ? "" : "s"}`;
/** "a", "a and b", "a, b and c". */
const listed = (items: readonly string[]) =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** What a part writes. */
const units: Readonly<Record<string, string>> = {
  lesson: "lesson",
  challenge: "challenge",
  card: "flashcard",
  bridge: "comparison",
};

/** Changing a course after its plan was approved: the changes themselves, and asking for them. */
export const updateCopy = {
  heading: terms.changesToCourse,
  intro: "Your course stays as it is until you approve these changes.",
  asked: (note: Name) => `You asked: "${note}"`,
  size: (topics: Name, lessons: Name, challenges: Name, parts: Name) => {
    const adds = [
      [topics, "topic"],
      [lessons, "lesson"],
      [challenges, "challenge"],
    ] as const;
    const items = adds.filter(([n]) => Number(n) > 0).map(([n, one]) => plural(n, one));
    return Number(lessons) + Number(challenges) > 0
      ? `Adds ${listed(items)} in ${plural(parts, "stage")}`
      : "Changes the outline only. No new lessons.";
  },
  status: {
    new: "New",
    changed: "Changed",
    renamed: "Renamed",
    moved: "Moved",
    deeper: "Deeper",
    removed: "Removed",
  },
  changes: "Changes by chapter",
  topics: (n: Name) => plural(n, "topic"),
  was: (title: Name) => `Was "${title}"`,
  from: (chapter: Name) => `From ${chapter}`,
  adds: (depths: Name) => `Adds ${depths}`,
  buildsOn: (topics: Name) => `Now builds on ${topics}`,
  buildsOnNothing: "No longer builds on other topics",
  reordered: "Topics in a new order",
  removedHint: "Removed topics leave the course. Your progress on them is kept.",
  sites: "New sites",
  sitesHint: "Lessons may read these sites once you approve.",
  siteTopics: (n: Name) => plural(n, "topic"),
  parts: "New stages",
  partSize: (n: Name, unit: Name) => plural(n, units[unit] ?? "lesson"),
  currentCourse: "Your current course",
  noSource: (topic: Name) => `No source found for ${topic}. Add a page, or remove the topic.`,
  oneSource: (topic: Name) => `Only one source for ${topic}.`,
  approveDisabled: "Every new topic needs at least one source first.",
  webNotice:
    "This course uses your own material. After you approve, new lessons read only the pages in the plan, and no other web pages.",
  approveOnly: "Approve only",
  discard: "Discard changes",
  removeNew: (title: Name) => `Remove ${title} from these changes`,
  discardTitle: "Discard these changes?",
  discardHint: "Your course stays as it is. The sources found for these changes are lost.",
  keepReviewing: "Keep reviewing",
  ready: "Your changes are ready to review.",
  approved: "Changes approved.",
  discarded: "Changes discarded.",
  preparing: "Finding out what to change. You can keep learning meanwhile.",
  noSourcesYet: (chapters: Name) => `No sources yet for ${chapters}.`,
  findAgain: "Find sources again",
  stale: "These changes no longer fit your course. Ask for them again, or discard them.",
  waiting: "Changes are waiting for your review.",

  askHint: "Say what to add, remove or change. You review a plan before anything is written.",
  askExample: "For example: add a chapter on testing.",
  web: "Search the web for good sources",
  webOn: "Your note, goal and prior knowledge may appear in web searches.",
  webOnDeeper: "Your goal and prior knowledge may appear in web searches.",
  webOff: "Uses only the sources this course already has.",
  names: "Names to share for this search",
  namesHint:
    "This course uses your own notes or tools, so its names may come from them. Untick any name you want to keep private. Shared names may appear in web searches.",
  nameKinds: { course: "Course", chapter: "Chapter", topic: "Topic", depth: "Depth" },
  keptPrivate: "Topics you keep private get sources only from your own material.",
  loadingNames: "Loading the names",
  submit: "Plan these changes",

  goDeeper: terms.goDeeper,
  deeperHint:
    "Choose the chapters and how deep to go. You review the plan before any lesson is written.",
  chapters: "Chapters",
  depth: terms.depth,
  noDeeper: (chapter: Name) => `This course has no deeper depth for ${chapter}.`,
  alreadyPlanned: "These chapters already have that depth, or it waits in your changes.",
  planDepth: (depth: Name) => `Plan ${depth}`,
  planDepthHint: (depth: Name) =>
    `${depth} isn't part of this course yet. Plan it first, then write it.`,
};
