import type { LessonMode } from "@learn-rig/contract";
import { isThemePreference, type ThemeAttributes } from "@learn-rig/ui";

const APPEARANCE = "learn-rig.appearance";
/** The lesson mode last loaded from settings, so a lesson renders in it before settings load. */
const LESSON_MODE = "learn-rig.lesson-mode";
/** The old per-device Step/Scroll toggle (FEAT-009), read once to move the choice to settings. */
const LEGACY_READER_MODE = "learn-rig.reader-mode";

function read(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The current tab still works when browser storage is unavailable.
  }
}

function remove(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to remove when browser storage is unavailable.
  }
}

export function appearance(theme: unknown, calm: unknown): ThemeAttributes {
  return {
    theme: typeof theme === "string" && isThemePreference(theme) ? theme : "system",
    calm: calm === true,
  };
}

export function readAppearance(): ThemeAttributes {
  try {
    const value = JSON.parse(read(APPEARANCE) ?? "null");
    return appearance(value?.theme, value?.calm);
  } catch {
    return appearance(undefined, undefined);
  }
}

export function writeAppearance(value: ThemeAttributes) {
  write(APPEARANCE, JSON.stringify(value));
}

export function readLessonMode(): LessonMode {
  return read(LESSON_MODE) === "step" ? "step" : "scroll";
}

export function writeLessonMode(value: LessonMode) {
  write(LESSON_MODE, value);
}

/**
 * Reads and removes the old toggle's choice. It holds "step" only if the learner picked Step,
 * because the old default was never written.
 */
export function takeLegacyReaderMode(): LessonMode | undefined {
  const value = read(LEGACY_READER_MODE);
  if (value === null) return undefined;
  try {
    window.localStorage.removeItem(LEGACY_READER_MODE);
  } catch {
    // Nothing to clean up when browser storage is unavailable.
  }
  return value === "step" ? "step" : "scroll";
}

const DRAFT = "arena-draft";
const draftKey = (rig: string, scenario: string) => `${DRAFT}:${rig}:${scenario}`;

/** An unsent Arena answer, kept on this device only. */
export function readDraft(rig: string, scenario: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(read(draftKey(rig, scenario)) ?? "null");
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

export function writeDraft(rig: string, scenario: string, sections: Record<string, string>) {
  write(draftKey(rig, scenario), JSON.stringify(sections));
}

export function clearDraft(rig: string, scenario: string) {
  try {
    window.localStorage.removeItem(draftKey(rig, scenario));
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

const NEW_COURSE_DRAFT = "learn-rig.new-course-draft";

/** The unsent form for a new course. In this tab only: the answers shouldn't outlive it. */
export function readNewCourseDraft(): unknown {
  try {
    return JSON.parse(window.sessionStorage.getItem(NEW_COURSE_DRAFT) ?? "null");
  } catch {
    return null;
  }
}

export function writeNewCourseDraft(draft: unknown) {
  try {
    window.sessionStorage.setItem(NEW_COURSE_DRAFT, JSON.stringify(draft));
  } catch {
    // The form still works when browser storage is unavailable.
  }
}

export function clearNewCourseDraft() {
  try {
    window.sessionStorage.removeItem(NEW_COURSE_DRAFT);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

export interface PlanAnswers {
  /** The text under each question. */
  readonly answers: Readonly<Record<string, string>>;
  /** The task they were last sent with, until it has ended, and what was sent. */
  readonly sent?: { readonly job: string; readonly answers: Readonly<Record<string, string>> };
}
const planAnswersKey = (rig: string) => `learn-rig.plan-answers:${rig}`;

const texts = (value: unknown): Record<string, string> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : {};

/** Answers to the questions of a plan. In this tab only, as they can be private. */
export function readPlanAnswers(rig: string): PlanAnswers {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(planAnswersKey(rig)) ?? "null");
    const answers = texts(value?.answers);
    return typeof value?.sent?.job === "string"
      ? { answers, sent: { job: value.sent.job, answers: texts(value.sent.answers) } }
      : { answers };
  } catch {
    return { answers: {} };
  }
}

export function writePlanAnswers(rig: string, value: PlanAnswers) {
  try {
    window.sessionStorage.setItem(planAnswersKey(rig), JSON.stringify(value));
  } catch {
    // The answers still work when browser storage is unavailable.
  }
}

const RECENT_SEARCHES = "learn-rig.recent-searches";
const RECENT_LIMIT = 5;

/** Recent searches, newest first, kept in this browser only and never sent anywhere. */
export function readRecentSearches(): string[] {
  try {
    const value: unknown = JSON.parse(read(RECENT_SEARCHES) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter((item): item is string => typeof item === "string" && item.trim() !== "")
      .map((item) => item.trim())
      .slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

/** Puts a query first, drops case-insensitive duplicates and keeps the newest five. */
export function addRecentSearch(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return readRecentSearches();
  const next = [
    trimmed,
    ...readRecentSearches().filter((item) => item.toLowerCase() !== trimmed.toLowerCase()),
  ].slice(0, RECENT_LIMIT);
  write(RECENT_SEARCHES, JSON.stringify(next));
  return next;
}

export function clearRecentSearches() {
  try {
    window.localStorage.removeItem(RECENT_SEARCHES);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

const HOW_IT_WORKS = "learn-rig.how-it-works";

/** True once the learner has pressed "Got it" on the first-run explainer. */
export function readHowItWorksDismissed() {
  return read(HOW_IT_WORKS) === "dismissed";
}

export function dismissHowItWorks() {
  write(HOW_IT_WORKS, "dismissed");
}

const BUILD_NOTIFICATIONS = "learn-rig.build-notifications";
/** Whether to notify about builds. Kept per browser, as the browser's own permission is. */
export function readBuildNotifications() {
  return read(BUILD_NOTIFICATIONS) === "on";
}
export function writeBuildNotifications(on: boolean) {
  if (on) write(BUILD_NOTIFICATIONS, "on");
  else remove(BUILD_NOTIFICATIONS);
}

const SEEN_LEVEL = "learn-rig:seen-level";
export function readSeenLevel() {
  const raw = read(SEEN_LEVEL);
  if (!raw || !/^\d+$/.test(raw)) return;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}
export function writeSeenLevel(level: number) {
  if (Number.isSafeInteger(level) && level > 0) write(SEEN_LEVEL, String(level));
}
