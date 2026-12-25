import {
  hostnameSchema,
  humanIdSchema,
  isReservedFolderName,
  MAX_HUMAN_ID_LENGTH,
  MAX_NEW_RIG_ANSWER_CHARS,
  MAX_NEW_RIG_COMPARE_CHARS,
  MAX_NEW_RIG_ENTRIES,
  MAX_START_PAGES,
  type NewRigOptions,
  type NewRigRequest,
  newRigRequestSchema,
  startPagesInputSchema,
} from "@learn-rig/contract";
import type { ApiError } from "../../api/client.js";
import { createCopy } from "../../copy/create.js";
import { fallback } from "../../copy/errors.js";

const { error: copy } = createCopy;

/** What the learner typed. Lists are text with one entry on each line. */
export interface CourseForm {
  readonly topic: string;
  readonly goal: string;
  readonly prior: string;
  readonly time: string;
  readonly compare: string;
  /** Undefined until the learner edits it: it then follows the topic. */
  readonly id: string | undefined;
  readonly sources: readonly string[];
  readonly preferSites: string;
  readonly avoidSites: string;
  readonly startPages: string;
  readonly model: string;
  readonly limit: string;
  readonly gitConsent: boolean;
}

export type Field = keyof CourseForm;
export type FieldErrors = Partial<Record<Field, string>>;

/** The fields in the order of the page, so focus goes to the first problem. */
export const FIELDS = [
  "topic",
  "goal",
  "prior",
  "time",
  "compare",
  "id",
  "sources",
  "preferSites",
  "avoidSites",
  "startPages",
  "model",
  "limit",
  "gitConsent",
] as const satisfies readonly Field[];

export const SOURCE_FIELDS: readonly Field[] = [
  "sources",
  "preferSites",
  "avoidSites",
  "startPages",
];
export const ADVANCED_FIELDS: readonly Field[] = ["model", "limit"];

export const EMPTY_FORM: CourseForm = {
  topic: "",
  goal: "",
  prior: "",
  time: "",
  compare: "",
  id: undefined,
  sources: [],
  preferSites: "",
  avoidSites: "",
  startPages: "",
  model: "",
  limit: "",
  gitConsent: false,
};

const MAX_LIMIT_USD = 1000;
const MAX_MODEL_CHARS = 200;

/** A short name from the topic. Empty when the topic has no Latin letters or digits. */
export function suggestCourseId(topic: string, takenIds: readonly string[]): string {
  const base = trimEnd(
    topic
      .normalize("NFKD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-/, "")
      .slice(0, MAX_HUMAN_ID_LENGTH),
  );
  if (base === "") return "";
  const taken = (id: string) => takenIds.includes(id) || isReservedFolderName(id);
  if (!taken(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`;
    const id = trimEnd(base.slice(0, MAX_HUMAN_ID_LENGTH - suffix.length)) + suffix;
    if (!taken(id)) return id;
  }
}

/** The path as typed or pasted. Windows copies a path with quotes around it. */
export const folderPath = (text: string) =>
  text
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .trim();

/** A name for a folder, from the last part of its path. */
export const suggestSourceId = (path: string, takenIds: readonly string[]) =>
  suggestCourseId(path.split(/[\\/]/).filter(Boolean).at(-1) ?? "", takenIds);

const trimEnd = (id: string) => id.replace(/-+$/, "");

/** The short name as the form shows it. */
export const courseId = (form: CourseForm, options: NewRigOptions) =>
  form.id ?? suggestCourseId(form.topic, options.takenIds);

/** The filled lines, each once. */
export function parseLines(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ];
}

/** The site a line names; a pasted address counts as its site. */
export function toSite(line: string): string | undefined {
  const text = line.trim().toLowerCase();
  let host = text.replace(/\/$/, "");
  if (/^https?:\/\//.test(text)) {
    try {
      host = new URL(text).hostname;
    } catch {
      return undefined;
    }
  }
  return hostnameSchema.safeParse(host).data;
}

type Built = { readonly request: NewRigRequest } | { readonly errors: FieldErrors };

/** The request, or what to change in each field first. */
export function buildNewRigRequest(form: CourseForm, options: NewRigOptions): Built {
  const errors: { -readonly [K in Field]?: string } = {};
  const text = (field: "topic" | "goal" | "prior" | "time" | "compare", max: number) => {
    const value = form[field].trim();
    if (value.length > max) errors[field] = copy.tooLong(max);
    return value === "" ? {} : { [field]: value };
  };
  const answers = {
    ...text("topic", MAX_NEW_RIG_ANSWER_CHARS),
    ...text("goal", MAX_NEW_RIG_ANSWER_CHARS),
    ...text("prior", MAX_NEW_RIG_ANSWER_CHARS),
    ...text("time", MAX_NEW_RIG_ANSWER_CHARS),
    ...text("compare", MAX_NEW_RIG_COMPARE_CHARS),
  };
  if (form.topic.trim() === "") errors.topic = copy.topicEmpty;

  const id = courseId(form, options).trim();
  if (!humanIdSchema.safeParse(id).success) errors.id = copy.id;
  else if (isReservedFolderName(id)) errors.id = copy.idReserved;
  else if (options.takenIds.includes(id)) errors.id = copy.idTaken;

  const known = new Set(options.sources.map((source) => source.id));
  if (form.sources.some((source) => !known.has(source))) errors.sources = copy.sourceGone;
  else if (form.sources.length > MAX_NEW_RIG_ENTRIES)
    errors.sources = copy.tooMany(MAX_NEW_RIG_ENTRIES);

  const sites = (field: "preferSites" | "avoidSites") => {
    const found = new Set<string>();
    for (const line of parseLines(form[field])) {
      const site = toSite(line);
      if (site === undefined) errors[field] ??= copy.site(line);
      else found.add(site);
    }
    if (found.size > MAX_NEW_RIG_ENTRIES) errors[field] ??= copy.tooMany(MAX_NEW_RIG_ENTRIES);
    return [...found];
  };
  const preferSites = sites("preferSites");
  const avoidSites = sites("avoidSites");

  const startPages = parseLines(form.startPages);
  const wrongPage = startPages.find((page) => !startPagesInputSchema.safeParse([page]).success);
  if (wrongPage !== undefined) errors.startPages = copy.page(wrongPage);
  else if (!startPagesInputSchema.safeParse(startPages).success)
    errors.startPages = copy.tooMany(MAX_START_PAGES);

  const flags: { model?: string; maxTotalUsd?: number } = {};
  const model = form.model.trim();
  if (model.length > MAX_MODEL_CHARS) errors.model = copy.tooLong(MAX_MODEL_CHARS);
  else if (model.startsWith("-")) errors.model = copy.model;
  else if (model !== "") flags.model = model;
  if (form.limit.trim() !== "") {
    const limit = Number(form.limit);
    if (!(limit > 0)) errors.limit = copy.limit;
    else if (limit > MAX_LIMIT_USD) errors.limit = copy.limitTooHigh(MAX_LIMIT_USD);
    else flags.maxTotalUsd = limit;
  }

  if (options.needsGitConsent && !form.gitConsent) errors.gitConsent = copy.git;
  if (Object.keys(errors).length > 0) return { errors };

  const parsed = newRigRequestSchema.safeParse({
    id,
    ...answers,
    sources: form.sources,
    preferSites,
    avoidSites,
    startPages,
    gitConsent: options.needsGitConsent,
    flags,
  });
  if (parsed.success) return { request: parsed.data };
  // Only a rule between fields is left: a site that is both to use and to avoid.
  for (const { path } of parsed.error.issues) {
    const field = fieldOf(path.join(".")) ?? "topic";
    errors[field] ??=
      field === "avoidSites" ? copy.siteBoth(avoidSites[Number(path[1])] ?? "") : fallback;
  }
  return { errors };
}

/** The field an issue of the request belongs to. */
function fieldOf(path: string): Field | undefined {
  if (path === "flags.model") return "model";
  if (path === "flags.maxTotalUsd") return "limit";
  const [first = ""] = path.split(".");
  return FIELDS.find((field) => field === first);
}

const BY_CODE: Readonly<Record<string, string>> = {
  course_id_taken: copy.idTaken,
  git_consent_required: copy.git,
  source_not_registered: copy.sourceGone,
};

/** The server's refusal by field; undefined when it belongs to none. */
export function mapServerIssues(
  { code, issues }: Pick<ApiError, "code" | "issues">,
  text: string,
): FieldErrors | undefined {
  const errors: { -readonly [K in Field]?: string } = {};
  for (const { path } of issues) {
    const field = fieldOf(path);
    if (field) errors[field] ??= BY_CODE[code] ?? text;
  }
  return Object.keys(errors).length > 0 ? errors : undefined;
}

/** A saved draft as a form. Consent is asked for again each time. */
export function formFromDraft(draft: unknown): CourseForm {
  if (typeof draft !== "object" || draft === null) return EMPTY_FORM;
  const saved = draft as Record<string, unknown>;
  const text = (field: Field) => {
    const value = saved[field];
    return typeof value === "string" ? value : "";
  };
  return {
    topic: text("topic"),
    goal: text("goal"),
    prior: text("prior"),
    time: text("time"),
    compare: text("compare"),
    id: typeof saved.id === "string" ? saved.id : undefined,
    sources: Array.isArray(saved.sources)
      ? saved.sources.filter((source) => typeof source === "string")
      : [],
    preferSites: text("preferSites"),
    avoidSites: text("avoidSites"),
    startPages: text("startPages"),
    model: text("model"),
    limit: text("limit"),
    gitConsent: false,
  };
}

/** What a draft holds: the form without the consent, and the name it was sent with. */
export function draftOf({ gitConsent: _, ...form }: CourseForm, sentAs?: string) {
  return sentAs === undefined ? form : { ...form, sentAs };
}

/** Whether the draft in this tab is the one this task was started with. */
export function isDraftOf(draft: unknown, id: unknown): boolean {
  return (
    typeof id === "string" &&
    typeof draft === "object" &&
    draft !== null &&
    "sentAs" in draft &&
    draft.sentAs === id
  );
}
