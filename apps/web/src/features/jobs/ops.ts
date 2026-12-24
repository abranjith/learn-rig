import { type Job, type JobRequest, jobRequestSchema, type RigDetail } from "@learn-rig/contract";
import { activityCopy } from "../../copy/activity.js";
import type { AvailableRig } from "../course/types.js";

export const rigOperations = [
  "next",
  "author",
  "assess",
  "refresh",
  "bridge-add",
  "review",
] as const;
export type RigOperation = (typeof rigOperations)[number];
type FormValues = Record<string, unknown>;
/** Undo and a whole build have their own controls, outside Course tools. */
export type CourseToolRequest = Exclude<JobRequest, { op: "revert" | "build" }>;
export type FieldIssues = Readonly<Record<string, readonly string[]>>;

export function opAvailability(detail: RigDetail, op: RigOperation, busy?: Job) {
  if (detail.availability !== "available")
    return { enabled: false, reason: activityCopy.unavailable };
  if (
    busy?.origin === "shell" &&
    busy.rigUuid === detail.uuid &&
    // While a build waits, the course is free for other tasks.
    busy.build?.state !== "waiting" &&
    (busy.status === "queued" || busy.status === "running")
  ) {
    return { enabled: false, reason: activityCopy.busy, jobId: busy.id };
  }
  if (op !== "bridge-add" && detail.curriculum.status !== "approved") {
    return { enabled: false, reason: activityCopy.needsApproval };
  }
  if (
    op === "next" &&
    detail.phases.every(({ state }) => state === "done" || state === "unsupported")
  ) {
    return { enabled: false, reason: activityCopy.allPartsAreDone };
  }
  return { enabled: true };
}

export function opDefaults(rig: AvailableRig, op: RigOperation): FormValues {
  switch (op) {
    case "author": {
      const level =
        rig.manifest.levels.find(({ id }) => {
          const coverage = rig.coverage.totals.levels[id];
          return coverage && coverage.written < coverage.expected;
        }) ?? rig.manifest.levels[0];
      return { level: level?.id };
    }
    case "assess":
      return { what: "cards" };
    case "refresh":
      return { checkOnly: true };
    case "review":
      return { bridges: true };
    default:
      return {};
  }
}

const numeric = new Set(["limit", "count", "maxBudgetUsd", "concurrency"]);
function clean(values: FormValues) {
  const entries: [string, unknown][] = [];
  for (const [name, value] of Object.entries(values)) {
    const clean = typeof value === "string" ? value.trim() : value;
    if (clean === undefined || clean === "" || (Array.isArray(clean) && !clean.length)) continue;
    entries.push([name, typeof clean === "string" && numeric.has(name) ? Number(clean) : clean]);
  }
  return Object.fromEntries(entries);
}

export function mapJobIssues(issues: readonly { path: string; message: string }[]): FieldIssues {
  const mapped: Record<string, string[]> = Object.create(null);
  for (const { path, message } of issues) {
    const [group, field] = path.split(".");
    const key =
      field && (group === "args" || group === "flags")
        ? field
        : group === "args" && /track.*node/i.test(message)
          ? "node"
          : group === "args" && message.startsWith("--count")
            ? "count"
            : "_form";
    const messages = mapped[key] ?? [];
    messages.push(/track.*node/i.test(message) ? activityCopy.invalidScope : message);
    mapped[key] = messages;
  }
  return mapped;
}

export function buildJobRequest(
  op: RigOperation,
  form: FormValues & { rig: string },
  flags: FormValues,
  terminal?: JobRequest["terminal"],
): { ok: true; request: CourseToolRequest } | { ok: false; issues: FieldIssues } {
  const { rig, ...args } = form;
  const advanced = clean(flags);
  const parsed = jobRequestSchema.safeParse({
    rig,
    op,
    args: clean(args),
    ...(Object.keys(advanced).length ? { flags: advanced } : {}),
    ...(terminal ? { terminal } : {}),
  });
  if (!parsed.success) {
    return {
      ok: false,
      issues: mapJobIssues(
        parsed.error.issues.map(({ path, message }) => ({
          path: path.join("."),
          message,
        })),
      ),
    };
  }
  if (parsed.data.op === "revert" || parsed.data.op === "build")
    return { ok: false, issues: { _form: [activityCopy.chooseACourseTask] } };
  return { ok: true, request: parsed.data };
}
