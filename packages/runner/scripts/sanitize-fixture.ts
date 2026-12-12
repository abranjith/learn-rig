/**
 * Turns a live Claude Code `stream-json` recording into a fixture that is safe to commit and
 * stable across recordings (FEAT-003 TASK-006): no personal paths, ids, signatures, thinking
 * text, timings that vary, or real costs.
 */

export interface PathPlaceholder {
  readonly path: string;
  readonly placeholder: string;
}

export interface SanitizeOptions {
  /** Paths to replace, e.g. the workspace with `<WORKSPACE>`; longest are applied first. */
  readonly paths: readonly PathPlaceholder[];
  /** The user's home folder, replaced with `<HOME>` after the specific paths. */
  readonly home?: string;
}

const DROPPED_KEYS = new Set([
  "capabilities",
  "startup_timing",
  "signature",
  "credential_expires_at",
]);
const COST_KEYS = new Set(["total_cost_usd", "costUSD", "cost_usd"]);
const FIXED_TIME = "2026-01-01T00:00:00.000Z";
const FIXED_EPOCH = 1767225600;

const ID_PATTERNS: readonly { readonly regex: RegExp; readonly prefix: string }[] = [
  { regex: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, prefix: "uuid" },
  { regex: /\bmsg_[A-Za-z0-9]+\b/g, prefix: "msg" },
  { regex: /\breq_[A-Za-z0-9]+\b/g, prefix: "req" },
  { regex: /\btoolu_[A-Za-z0-9]+\b/g, prefix: "toolu" },
];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Every spelling of a path that may appear in output: as is, with / or \, doubled \. */
function pathVariants(path: string): string[] {
  const forward = path.replaceAll("\\", "/");
  const back = path.replaceAll("/", "\\");
  return [...new Set([path, forward, back, back.replaceAll("\\", "\\\\")])].sort(
    (a, b) => b.length - a.length,
  );
}

export function createSanitizer(options: SanitizeOptions) {
  const ids = new Map<string, string>();
  const counters = new Map<string, number>();
  const replacements = [
    ...[...options.paths].sort((a, b) => b.path.length - a.path.length),
    ...(options.home === undefined ? [] : [{ path: options.home, placeholder: "<HOME>" }]),
  ].flatMap(({ path, placeholder }) =>
    pathVariants(path).map((variant) => ({
      regex: new RegExp(escapeRegExp(variant), "gi"),
      placeholder,
    })),
  );

  function stableId(value: string, prefix: string): string {
    let id = ids.get(value);
    if (id === undefined) {
      const next = (counters.get(prefix) ?? 0) + 1;
      counters.set(prefix, next);
      id =
        prefix === "uuid"
          ? `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`
          : `${prefix}_${String(next).padStart(4, "0")}`;
      ids.set(value, id);
    }
    return id;
  }

  function cleanString(value: string): string {
    let text = value;
    for (const { regex, placeholder } of replacements) {
      text = text.replace(regex, placeholder);
    }
    for (const { regex, prefix } of ID_PATTERNS) {
      text = text.replace(regex, (match) => stableId(match, prefix));
    }
    return text;
  }

  function clean(value: unknown, key: string | undefined): unknown {
    if (typeof value === "string") {
      if (key === "timestamp") {
        return FIXED_TIME;
      }
      return cleanString(value);
    }
    if (typeof value === "number") {
      if (key !== undefined && COST_KEYS.has(key)) {
        return 0.001;
      }
      if (key === "utilization") {
        return 0.5;
      }
      if (key === "resetsAt") {
        return FIXED_EPOCH;
      }
      return value;
    }
    if (typeof value === "boolean") {
      return key === "analytics_disabled" ? false : value;
    }
    if (Array.isArray(value)) {
      return value.map((item) => clean(item, undefined));
    }
    if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [entryKey, entry] of Object.entries(record)) {
        if (DROPPED_KEYS.has(entryKey)) {
          continue;
        }
        if (entryKey === "thinking" && record.type === "thinking") {
          out[entryKey] = "";
          continue;
        }
        out[entryKey] = clean(entry, entryKey);
      }
      return out;
    }
    return value;
  }

  return {
    /** Sanitizes one stdout line; a line that isn't JSON is kept with its strings cleaned. */
    line(line: string): string {
      try {
        return JSON.stringify(clean(JSON.parse(line), undefined));
      } catch {
        return cleanString(line);
      }
    },
    /** Sanitizes any other text (expected summaries, folder lists). */
    text: cleanString,
  };
}

/** Sanitizes a whole recording with one id map, so ids are numbered by first appearance. */
export function sanitizeLines(lines: readonly string[], options: SanitizeOptions): string[] {
  const sanitizer = createSanitizer(options);
  return lines.map((line) => sanitizer.line(line));
}
