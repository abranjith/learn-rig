export const hiddenLabel = "Hidden topic. Explore to reveal.";
export const topicLabel = (title: string, state: string) => `${title}, ${state}`;
export const mapCopy = {
  label: "Course map",
  loading: "Loading the map",
  none: "No topics yet.",
  depth: "Depth",
  builds: "Builds on",
  close: "Close",
  secret: "Hidden until you explore",
  selected: (title: string) => `${title} selected`,
  progress: (read: number, total: number) => `${read} of ${total} read`,
  missing: (label: string) => `${label}: not written yet`,
  hidden: "Hidden topic",
  hint: "Explore to reveal",
  next: "Up next",
  challenge: "Challenge",
  passed: "Challenge · Passed",
  hiddenState: "Hidden",
  unknown: "A hidden topic",
  hiddenSummary:
    "Its name appears when you read this chapter's overview. You can still open it now.",
  start: "Start lesson",
  again: "Read again",
  anyway: "Open anyway",
  open: "Open challenge",
  empty: "Not written yet.",
  revealHint: "Read a chapter overview to reveal hidden topics.",
};
