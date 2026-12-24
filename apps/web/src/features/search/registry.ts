import type { RigSummary } from "@learn-rig/contract";
import type { GlossaryEntry } from "../../copy/glossary.js";
import { homeCopy } from "../../copy/home.js";
import { searchCopy } from "../../copy/search.js";
import * as paths from "../../routes/paths.js";
import { opLabel } from "../jobs/describe.js";
import { rigOperations } from "../jobs/ops.js";

/** Every handler search can run. `runAction` is the only code that runs one (plan §6). */
export const ACTION_IDS = [
  "theme-paper",
  "theme-graphite",
  "theme-system",
  "game-on",
  "game-off",
  "lesson-step",
  "lesson-scroll",
  "review-start",
  "course-create",
  "course-add",
] as const;
export type ActionId = (typeof ACTION_IDS)[number];

/** What `when` sees: the theme preference, whether game elements are off and the lesson mode. */
export interface RegistryState {
  readonly theme: string;
  readonly calm: boolean;
  readonly lessonMode?: "scroll" | "step";
}

/** Text a client entry is matched on. */
export interface ClientEntry {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly keywords: readonly string[];
}

interface EntryBase extends ClientEntry {
  /**
   * True when the entry changes a course: search then only navigates to the page that holds its
   * confirm dialog, and never runs it.
   */
  readonly confirm: boolean;
  /** Hides an entry that would do nothing in the current state. */
  readonly when?: (state: RegistryState) => boolean;
}

export type RegistryEntry =
  | (EntryBase & {
      readonly confirm: false;
      readonly kind: "page" | "setting";
      readonly target: string;
      readonly action?: undefined;
    })
  | (EntryBase & {
      readonly kind: "action";
      readonly confirm: false;
      readonly action: ActionId;
      readonly target?: undefined;
    })
  | (EntryBase & {
      readonly kind: "action";
      readonly confirm: true;
      readonly target: string;
      readonly action?: undefined;
    });

const { entries } = searchCopy;
type EntryText = Omit<ClientEntry, "id">;
const page = (
  id: string,
  text: EntryText,
  target: string,
  kind: "page" | "setting" = "page",
): RegistryEntry => ({
  id,
  kind,
  ...text,
  target,
  confirm: false,
});
const action = (
  id: string,
  text: EntryText,
  handler: ActionId,
  when?: (state: RegistryState) => boolean,
): RegistryEntry => ({
  id,
  kind: "action",
  ...text,
  action: handler,
  confirm: false,
  ...(when ? { when } : {}),
});

/** The pages, settings and actions the shell knows, in display order. */
export const REGISTRY: readonly RegistryEntry[] = [
  page("page-home", entries.home, paths.home()),
  page("page-review", entries.review, paths.review()),
  page("page-journey", entries.journey, paths.journey()),
  {
    ...page("page-stickers", entries.stickers, paths.journey({ section: "stickers" })),
    when: ({ calm }) => !calm,
  },
  page("page-activity", entries.activity, paths.activity()),
  page("page-settings", entries.settings, paths.settings()),
  page("setting-words", entries.words, paths.words(), "setting"),
  action("action-review-start", entries.reviewStart, "review-start"),
  action("action-course-create", entries.courseCreate, "course-create"),
  action("action-course-add", entries.courseAdd, "course-add"),
  action("action-theme-paper", entries.themePaper, "theme-paper", (s) => s.theme !== "light"),
  action(
    "action-theme-graphite",
    entries.themeGraphite,
    "theme-graphite",
    (s) => s.theme !== "dark",
  ),
  action("action-theme-system", entries.themeSystem, "theme-system", (s) => s.theme !== "system"),
  action("action-game-off", entries.gameOff, "game-off", (s) => !s.calm),
  action("action-game-on", entries.gameOn, "game-on", (s) => s.calm),
  action("action-lesson-step", entries.lessonStep, "lesson-step", (s) => s.lessonMode !== "step"),
  action(
    "action-lesson-scroll",
    entries.lessonScroll,
    "lesson-scroll",
    (s) => s.lessonMode === "step",
  ),
];

/** The registry entries that apply in this state. */
export function visibleEntries(state: RegistryState, registry = REGISTRY) {
  return registry.filter((entry) => entry.when?.(state) ?? true);
}

export interface CourseEntry extends ClientEntry {
  readonly target: string;
  readonly available: boolean;
}

/** One entry per course from the cached `/api/rigs` list, sorted by title. */
export function courseEntries(rigs: readonly RigSummary[]): CourseEntry[] {
  return rigs
    .toSorted((a, b) => a.title.localeCompare(b.title))
    .map((rig) => ({
      id: rig.uuid,
      title: rig.title,
      description:
        rig.availability === "available"
          ? searchCopy.chapters(rig.counts?.tracks ?? 0)
          : homeCopy.availability[rig.availability],
      keywords: [rig.id],
      target: paths.course(rig.uuid),
      available: rig.availability === "available",
    }));
}

export interface WordEntry extends ClientEntry {
  readonly word: GlossaryEntry;
}

/** One entry per glossary word. Choosing one shows its meaning; it has no page. */
export function wordEntries(glossary: readonly GlossaryEntry[]): WordEntry[] {
  return glossary.map((word) => ({
    id: word.id,
    title: word.term,
    description: word.meaning,
    keywords: word.aliases ?? [],
    word,
  }));
}

/** Course changes always require confirmation on the destination page. */
export function courseToolEntries(rigs: readonly RigSummary[]): RegistryEntry[] {
  return rigs
    .filter((rig) => rig.availability === "available")
    .flatMap(({ id, uuid, title }) => {
      const prefix = `tools-${uuid}`;
      return [
        page(
          prefix,
          { title: searchCopy.toolTitle(searchCopy.tools, title), description: "", keywords: [id] },
          paths.courseTools(uuid),
        ),
        page(
          `plan-${uuid}`,
          {
            title: searchCopy.toolTitle(searchCopy.plan.title, title),
            description: searchCopy.plan.description,
            keywords: [id, ...searchCopy.plan.keywords],
          },
          paths.coursePlan(uuid),
        ),
        ...rigOperations.map(
          (op): RegistryEntry => ({
            id: `${prefix}-${op}`,
            kind: "action",
            confirm: true,
            title: searchCopy.toolTitle(
              op === "review" ? searchCopy.checkLessons : opLabel(op),
              title,
            ),
            description: "",
            keywords: [id, op],
            target: paths.courseTools(uuid, { op }),
          }),
        ),
      ];
    });
}
