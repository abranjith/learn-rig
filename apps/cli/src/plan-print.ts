import { type CoursePlan, isThin, type PlannedSource } from "@learn-rig/contract";

/**
 * A course's plan for the terminal (FEAT-024). Titles and reasons come from web pages and from
 * an agent, so every value is printed as one plain line without control characters.
 */

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One line of plain text: escape sequences and other control characters are removed. */
export function plain(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

const DAY: Intl.DateTimeFormatOptions = { timeZone: "UTC", month: "long", year: "numeric" };

/** "Updated May 2024" when the page states its date, else when learn-rig opened it. */
function pageAge(source: PlannedSource): string {
  if (source.published !== undefined) {
    const date = new Intl.DateTimeFormat("en-GB", DAY).format(new Date(source.published));
    return `Updated ${date}`;
  }
  const date = new Intl.DateTimeFormat("en-GB", { ...DAY, day: "numeric" });
  return `Opened ${date.format(new Date(source.openedAt))}`;
}

function origin({ via }: PlannedSource): string {
  switch (via.type) {
    case "web":
      return new URL(via.url).hostname;
    case "local":
      return `your notes, ${via.path}`;
    case "mcp":
      return `your source ${via.source}`;
  }
}

export function section(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : ["", title, ...lines.map((line) => `  ${line}`)];
}

function attention(plan: CoursePlan): string[] {
  const topics = (reason: "no-source" | "one-source", text: string) =>
    plan.attention
      .filter((topic) => topic.reason === reason)
      .map(({ title, thin }) => {
        const short = thin === 0 ? "" : `, and ${count(thin, "short page")} that can't count`;
        return `${plain(title)}: ${text}${short}`;
      });
  return [
    ...topics("no-source", "no source"),
    ...plan.questions.map((question) => `Question for you: ${plain(question)}`),
    ...topics("one-source", "only one source"),
    ...(plan.referencesShort ? ["The outline is based on fewer than two references."] : []),
  ];
}

/** The title of a planned source, where it is, and how old it is. */
export function sourceLine(source: PlannedSource): string {
  const short = isThin(source) ? ", short page" : "";
  return `${plain(source.title)} [${plain(origin(source))}] ${pageAge(source)}${short}`;
}

/** The course's own names for its depths and comparisons, by id. */
export type PlanLabels = ReadonlyMap<string, string>;

function chapterLines(chapter: CoursePlan["chapters"][number], labels: PlanLabels): string[] {
  const label = (id: string) => plain(labels.get(id) ?? id);
  const comparison = (source: PlannedSource) =>
    source.bridge === undefined ? "" : ` (for the comparison with ${label(source.bridge)})`;
  return chapter.topics.flatMap((topic) => {
    const notes = [
      ...(topic.role === "boss" ? ["challenge"] : []),
      ...(topic.depths.length === 0 ? [] : [topic.depths.map(label).join(", ")]),
    ];
    return [
      `- ${plain(topic.title)}${notes.length === 0 ? "" : ` (${notes.join("; ")})`}`,
      ...(topic.summary === undefined ? [] : [`    ${plain(topic.summary)}`]),
      ...topic.sources.flatMap((source) => {
        return [`    * ${sourceLine(source)}${comparison(source)}`, `      ${plain(source.why)}`];
      }),
      ...topic.requests.map(
        (request) =>
          `    ? A lesson asked for ${plain("site" in request ? request.site : request.page)} (${label(request.depth)}): ${plain(request.reason)}`,
      ),
    ];
  });
}

function siteLines(plan: CoursePlan): string[] {
  return plan.sites.flatMap(({ name, hosts, topics }) => {
    const waiting = hosts.filter(({ approved }) => !approved).map(({ host }) => host);
    const line = `${name}: ${count(topics, "topic")}`;
    if (waiting.length === 0) return [line];
    const all = waiting.length === hosts.length;
    return [
      `${line}, waiting for approval${all && waiting[0] === name ? "" : `: ${waiting.join(", ")}`}`,
    ];
  });
}

export function formatPlan(plan: CoursePlan, rigArg: string, labels: PlanLabels): string {
  const { size } = plan;
  const asked = [
    ...new Set(
      plan.chapters.flatMap(({ topics }) =>
        topics.flatMap(({ requests }) =>
          requests.map((request) => ("site" in request ? request.site : request.page)),
        ),
      ),
    ),
  ];
  const lines = [
    `${plain(plan.title)} (${plan.id})`,
    `${plan.status === "approved" ? "Approved" : "Proposed"}: ${count(size.chapters, "chapter")}, ${count(size.topics, "topic")}, ${count(size.parts, "part")}, ${count(size.lessons, "lesson")}`,
    ...(plan.researched ? [] : [`No sources yet. To find them, run rig research ${rigArg}`]),
    ...section("Needs your attention", attention(plan)),
    ...plan.chapters.flatMap((chapter) =>
      section(`Chapter: ${plain(chapter.title)} (${chapter.id})`, chapterLines(chapter, labels)),
    ),
    ...section(
      "Left out",
      plan.leftOut.map(({ title, why }) => `${plain(title)}: ${plain(why)}`),
    ),
    ...section(
      "Main references",
      plan.references.flatMap(({ title, url, why }) => [
        `${plain(title)}: ${plain(url)}`,
        `  ${plain(why)}`,
      ]),
    ),
    ...section("Sites", siteLines(plan)),
    ...section("Sites to avoid", plan.avoid.map(plain)),
    ...section("Sites lessons asked for", asked.map(plain)),
    ...section(
      "Build order",
      plan.parts.map(
        ({ title, op, lessons, done }, index) =>
          `${index + 1}. ${plain(title)}: ${op === "author" ? count(lessons, "lesson") : "practice"}${done === 0 ? "" : `, ${done} done`}`,
      ),
    ),
    ...(plan.pendingChangeSet
      ? ["", `Changes are waiting for approval. To apply them, run rig approve ${rigArg}`]
      : []),
  ];
  return `${lines.join("\n")}\n`;
}
