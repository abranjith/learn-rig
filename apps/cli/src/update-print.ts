import { type CourseUpdate, levelId, type Rig, type UpdateTopic } from "@learn-rig/contract";
import { count, plain, section, sourceLine } from "./plan-print.js";

/** The changes that wait for approval, for the terminal (FEAT-030). */

const listed = (items: readonly string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

function sizeLine({ size, parts }: CourseUpdate): string {
  const { topics, lessons, challenges } = size;
  if (lessons + challenges === 0) return "Changes the outline only. No new lessons.";
  return `Adds ${count(topics, "topic")}, ${count(lessons, "lesson")} and ${count(challenges, "challenge")} in ${count(parts.length, "part")}`;
}

/** What `rig plan` and the commands that make changes print about them. */
export function formatUpdate(update: CourseUpdate, rig: Rig, rigArg: string): string {
  const labels = new Map(rig.manifest.levels.map(({ label }, index) => [levelId(index), label]));
  const depths = (levels: readonly string[]) =>
    listed(levels.map((level) => plain(labels.get(level) ?? level)));
  const head = ["Changes waiting for approval", `You asked: "${plain(update.note)}"`];
  if (update.problems.length > 0) {
    return [
      ...head,
      "These changes no longer fit the course. Ask for them again, or drop them.",
      ...update.problems.map(({ message }) => `  ${plain(message)}`),
      `To drop them, run rig plan edit ${rigArg} --discard-changes`,
      "",
    ].join("\n");
  }

  const topicLines = (topic: UpdateTopic): string[] => {
    const title = `${plain(topic.title)} (${topic.id})`;
    const adds = topic.levels.length === 0 ? "" : `, adds ${depths(topic.levels)}`;
    const from = plain(topic.from ?? "");
    const text = {
      new: `+ ${title}${topic.levels.length === 0 ? "" : `: ${depths(topic.levels)}`}`,
      removed: `- ${title}`,
      renamed: `~ ${title}: was "${from}"${adds}`,
      moved: `~ ${title}: from ${from}${adds}`,
      deeper: `~ ${title}${adds}`,
      changed: `~ ${title}: now builds on ${listed(topic.requires.map(plain)) || "nothing else"}${adds}`,
    }[topic.status];
    return [text, ...topic.planned.map((source) => `    * ${sourceLine(source)}`)];
  };
  const chapterMark = { new: " (new)", changed: "", removed: " (removed)" } as const;
  const lines = [
    ...head,
    sizeLine(update),
    ...section(
      "Needs your attention",
      update.attention.map(({ kind, title, node }) =>
        kind === "no-source"
          ? `No source found for ${plain(title)} (${node}). Add a page, or remove the topic.`
          : `Only one source for ${plain(title)}.`,
      ),
    ),
    ...update.chapters.flatMap((chapter) =>
      section(`Chapter: ${plain(chapter.title)}${chapterMark[chapter.status]}`, [
        ...(chapter.reordered ? ["Topics in a new order"] : []),
        ...chapter.topics.flatMap(topicLines),
      ]),
    ),
    ...section(
      "New sites",
      update.sites.map(({ host, topics }) => `${host}: ${count(topics, "topic")}`),
    ),
    ...section(
      "New parts",
      update.parts.map(
        ({ title, op, total }) =>
          `${plain(title)}: ${op === "author" ? count(total, "lesson") : "practice"}`,
      ),
    ),
    ...section(
      "Left out",
      update.leftOut.map(({ title, why }) => `${plain(title)}: ${plain(why)}`),
    ),
    ...(update.openWebChange
      ? [
          "",
          "This course uses your own material. After you approve, new lessons read only the pages in the plan, and no other web pages.",
        ]
      : []),
  ];
  return `${lines.join("\n")}\n`;
}

/** How to go on once the changes wait. */
export function readyLines(rigArg: string): string[] {
  return [
    "Changes are ready. Nothing in the rig has changed yet.",
    `Next: \`rig approve ${rigArg}\` to apply them, \`rig revise ${rigArg} "<note>"\` to change them, or \`rig plan edit ${rigArg} --discard-changes\` to drop them.`,
  ];
}
