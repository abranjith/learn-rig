type Name = string | number;
const plural = (n: Name, one: string) => `${n} ${one}${Number(n) === 1 ? "" : "s"}`;

/** Why a source could not be read. A code without a text here gets the general one. */
const reasons: ReadonlyMap<string, string> = new Map([
  ["not_found", "It wasn't found."],
  ["outside_root", "It is outside the folder you connected."],
  ["not_a_file", "It isn't a file."],
  ["too_large", "It is too large to read."],
  ["not_text", "It has no text to read."],
  ["not_utf8", "It has no text to read."],
  ["not_allowed", "This course may not read it."],
  ["avoided_site", "You blocked this site."],
  ["private_address", "It isn't on the public web."],
  ["redirect", "It leads to another site."],
  ["http_status", "The site didn't open the page."],
  ["timeout", "It took too long to open."],
  ["tool_error", "The tool that reads it reported a problem."],
  ["too_little_text", "It has too little text."],
]);

/** What a check of the sources found, before anything is rewritten. */
export const refreshCopy = {
  heading: "Sources checked",
  counts: (checked: Name, unchanged: Name, changed: Name, unreadable: Name) =>
    `${checked} checked · ${unchanged} unchanged · ${changed} changed · ${unreadable} could not be read`,
  nothingChanged: "Every source is unchanged. Your lessons are up to date.",
  changed: "What changed",
  lastRead: (source: Name, date: Name) => `${source}, last read ${date}`,
  rewrite: "Lessons to rewrite",
  topics: (n: Name) => plural(n, "topic"),
  comparison: (name: Name) => `Comparison with ${name}`,
  checkedByPerson: "Checked by a person. It will need checking again.",
  unreadable: "Could not be read",
  unreadableSource: (source: Name, code: Name) =>
    `${source}: ${reasons.get(String(code)) ?? "It could not be opened."}`,
  leftAlone: "Lessons left alone",
  leftAloneHint: "These lessons stay as they are, because their source could not be read.",
  leftForLater: "These lessons stay as they are for now, because of the limit you set.",
  nothingYet: "Nothing has been rewritten yet.",
  start: (lessons: Name, comparisons: Name) =>
    `Rewrite ${[
      ...(Number(lessons) > 0 || Number(comparisons) === 0 ? [plural(lessons, "lesson")] : []),
      ...(Number(comparisons) > 0 ? [plural(comparisons, "comparison")] : []),
    ].join(" and ")}`,
  stale: "The sources changed again since this list was made. Nothing was rewritten.",
  checkAgain: "Check again",
  dialogHint: "Finds sources that changed. You see the list before anything is rewritten.",
};
