import { terms } from "./terms.js";
export const homeCopy = {
  outline: terms.outlineReady,
  addTitle: "Add a course",
  addCourse: "Add course",
  folderPath: "Folder path",
  folderHint: "Paste the full path to the course folder.",
  library: "Your courses",
  git: "To set up Git for this course, run your next editing command with",
  loading: "Loading courses",
  empty: "Add a course to get started.",
  unreadableFolders: "Unreadable folders",
  removeCourse: "Remove course",
  cancel: "Cancel",
  added: "Added",
  availability: {
    invalid: "Needs attention",
    incompatible: "Needs an update",
    missing: "Folder missing",
    unregistered: "Removed",
  },
  options: (title: string) => `Options for ${title}`,
  removeHint: (title: string) =>
    `Remove ${title} from your list. Your folder and learning history stay where they are.`,
  counts: (c: number, t: number, l: number) =>
    `${c} ${c === 1 ? "chapter" : "chapters"} · ${t} ${t === 1 ? "topic" : "topics"} · ${l} ${l === 1 ? "lesson" : "lessons"}`,
};
