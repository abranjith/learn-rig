import { applyPlanEdits, type OpenedPage, type PlanEdit, type Rig } from "../../src/index.js";
import { check, errorsOf, type RigFiles } from "./rig-files.js";

/** A small course with three chapters, two depths and planned pages, for the plan's rules. */

export interface CourseOptions {
  readonly status?: "proposed" | "approved";
  readonly contract?: string;
  readonly domains?: readonly string[];
  readonly startPages?: readonly string[];
  /** The value of `phases`, as JSON. */
  readonly parts?: readonly object[];
  /** The value of `avoid` in `research.yaml`; no file when absent. */
  readonly avoid?: readonly string[];
  /** Topic → addresses of its planned pages. */
  readonly planned?: Readonly<Record<string, readonly string[]>>;
  /** Topic → levels of its lessons. */
  readonly lessons?: Readonly<Record<string, readonly number[]>>;
  readonly files?: RigFiles;
}

export const PARTS = [
  { id: "l0-all", title: "First look", op: "author", args: { level: "L0" } },
  { id: "l1-all", title: "More depth", op: "author", args: { level: "L1" } },
  { id: "l2-roots", title: "All of it", op: "author", args: { level: "L2", tracks: ["roots"] } },
  { id: "challenges", title: "Challenges", op: "assess", args: { what: "scenarios" } },
];

const chapter = (id: string, topics: readonly [string, string[]][]) => ({
  id,
  title: `Chapter ${id}`,
  nodes: [
    { id: `${id}-overview`, title: `${id} at a glance`, role: "overview" },
    ...topics.map(([topic, requires]) => ({
      id: topic,
      title: `Topic ${topic}`,
      summary: "What it is.",
      requires,
    })),
    { id: `${id}-boss`, title: `${id} review`, role: "boss" },
  ],
});

const HASH = `sha256:${"0".repeat(64)}`;

export function plannedPage(url: string, id: string) {
  return {
    id,
    via: { type: "web", tool: "web", url },
    title: `Page ${id}`,
    mediaType: "text/html",
    why: "It helps.",
    openedAt: "2026-12-23T10:15:00Z",
    chars: 6000,
  };
}

export const webRecord = (id: string, url: string) => ({
  id,
  via: { type: "web", tool: "WebFetch", url },
  fetchedAt: "2026-12-10T12:00:00Z",
  hash: HASH,
});

export function lesson(cites: readonly string[] = [], sources: readonly string[] = cites): string {
  const cite = cites.length === 0 ? "" : ` cite="${cites.join(" ")}"`;
  const beat = (n: number) =>
    `:::beat[Step ${n}]{#b${n}${n === 1 ? cite : ""}}\nOne idea in a sentence.\n:::\n`;
  return `---\nsources: [${sources.join(", ")}]\nstatus: draft\ngenerated: { by: hand, at: 2026-12-11T00:00:00Z }\n---\n\n${[1, 2, 3].map(beat).join("\n")}`;
}

export function courseFiles(options: CourseOptions = {}): RigFiles {
  const files: RigFiles = {
    "rig.yaml": JSON.stringify({
      contract: options.contract ?? "^1.3.0",
      uuid: "0b3f8e4c-5d6a-4b7c-8d9e-0f1a2b3c4d5e",
      id: "garden",
      title: "A small garden",
      license: "CC-BY-4.0",
      citations: "optional",
      learner: { persona: "A curious beginner." },
      levels: ["Overview", "Practice", "Mastery"].map((label) => ({
        label,
        guidance: "Say it plainly.",
        wordBudget: 500,
      })),
      mentor: { name: "Rowan", voice: "Patient." },
      boss: { flavor: "Plan a bed." },
      sourcePolicy: { web: { domains: options.domains ?? [] } },
      ...(options.startPages === undefined ? {} : { startPages: options.startPages }),
      phases: options.parts ?? PARTS,
    }),
    "curriculum.yaml": JSON.stringify({
      status: options.status ?? "proposed",
      tracks: [
        chapter("roots", [
          ["soil", []],
          ["water", ["soil"]],
          ["seeds", ["water", "soil"]],
        ]),
        chapter("stems", [
          ["shoots", ["seeds"]],
          ["leaves", ["shoots"]],
        ]),
        chapter("fruit", [["harvest", ["leaves", "roots-overview"]]]),
      ],
    }),
    ...(options.avoid === undefined
      ? {}
      : { "research.yaml": JSON.stringify({ avoid: options.avoid }) }),
  };
  for (const [topic, urls] of Object.entries(options.planned ?? {})) {
    files[`nodes/${topic}/sources.yaml`] = JSON.stringify({
      records: [],
      planned: urls.map((url, index) => plannedPage(url, `p${index + 1}`)),
    });
  }
  for (const [topic, levels] of Object.entries(options.lessons ?? {})) {
    for (const level of levels) files[`nodes/${topic}/L${level}.md`] = lesson();
  }
  return { ...files, ...options.files };
}

export async function course(options: CourseOptions = {}): Promise<Rig> {
  const { result } = await check(courseFiles(options));
  const errors = errorsOf(result.diagnostics);
  if (result.rig === undefined || errors.length > 0) {
    throw new Error(`the test course did not load: ${JSON.stringify(errors)}`);
  }
  return result.rig;
}

export const opened = (url: string, extra: Partial<OpenedPage> = {}): OpenedPage => ({
  url,
  title: "A page about it",
  mediaType: "text/html",
  openedAt: "2026-12-23T12:00:00.000Z",
  chars: 4000,
  ...extra,
});

/** Applies edits that must work, and returns the course after them. */
export function apply(rig: Rig, edits: readonly PlanEdit[], pages?: Map<number, OpenedPage>) {
  const { problems, notes, next } = applyPlanEdits(rig, edits, pages);
  if (next === undefined) throw new Error(`refused: ${JSON.stringify(problems)}`);
  return { next, notes, codes: notes.map(({ code }) => code) };
}

export const codesOf = (rig: Rig, edits: readonly PlanEdit[], pages?: Map<number, OpenedPage>) =>
  applyPlanEdits(rig, edits, pages).problems.map(({ index, code }) => [index, code]);

/** Chapter → topic ids, active and retired. */
export const outline = (rig: Rig) =>
  Object.fromEntries((rig.curriculum?.tracks ?? []).map((t) => [t.id, t.nodes.map((n) => n.id)]));

export const requiresOf = (rig: Rig, id: string) =>
  rig.curriculum?.tracks.flatMap(({ nodes }) => nodes).find((node) => node.id === id)?.requires;

/** Part id → its chapters, or "all". */
export const partsOf = (rig: Rig) =>
  rig.manifest.phases.map(({ id, args }) => [id, args.level ?? "-", args.tracks ?? "all"]);
