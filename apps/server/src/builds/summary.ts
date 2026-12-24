import {
  type BuildPart,
  type BuildProblem,
  type BuildProgress,
  type BuildState,
  type BuildSummary,
  buildParts,
  buildReasonSchema,
  buildTotals,
  contentIdSchema,
  type Job,
  MAX_UNWRITTEN,
  parseWorkScope,
  type Rig,
  rigCoverage,
  timeLeft,
  type UnwrittenReason,
  unwrittenLessons,
  type WorkNow,
} from "@learn-rig/contract";
import type { BuildRecord, BuildStatus, CatalogRow, JobRecord } from "@learn-rig/store";
import type { BuildHistory } from "./history.js";

const REASONS: Readonly<Record<string, UnwrittenReason>> = {
  gates: "checks",
  budget_exceeded: "budget",
  source_missing: "source",
  needs_lessons: "earlier_lesson",
};

const ACTIVE: ReadonlySet<BuildState> = new Set(["running", "waiting"]);

/** Where a build stands whose process ended without saying so; undefined while it runs. */
export function endedBuildState(status: Job["status"]): BuildStatus | undefined {
  const continuesAt = null;
  switch (status) {
    case "cancelled":
    case "interrupted":
      return { state: "stopped", reason: status, continuesAt };
    case "failed":
      return { state: "stopped", reason: "job_stopped", continuesAt };
    case "succeeded":
      return { state: "finished", reason: "complete", continuesAt };
    default:
      return undefined;
  }
}

/** The stored state, unless the job has ended and the state doesn't know it. */
export function currentBuildState(
  status: Job["status"],
  stored: BuildStatus | undefined,
): BuildStatus {
  const running: BuildStatus = { state: "running", reason: null, continuesAt: null };
  if (stored && !ACTIVE.has(stored.state)) return stored;
  return endedBuildState(status) ?? stored ?? running;
}

export interface BuildSummaryInput {
  readonly job: JobRecord;
  readonly stored: BuildRecord | undefined;
  readonly latest: boolean;
  readonly pauseAfterPart: boolean;
  readonly course: CatalogRow | undefined;
  /** The course as last loaded; undefined when it isn't available. */
  readonly rig: Rig | undefined;
  /** The jobs of the build, oldest first. */
  readonly children: () => readonly JobRecord[];
  readonly history: BuildHistory | undefined;
  readonly now: WorkNow | undefined;
}

const partsOf = (rig: Rig) => buildParts(rig, { availableOps: ["author", "assess"] });
const isOpen = ({ state }: BuildPart) => state !== "done" && state !== "unsupported";

function names(rig: Rig, node: string | undefined, level: string | undefined) {
  const topic = rig.curriculum?.tracks.flatMap(({ nodes }) => nodes).find(({ id }) => id === node);
  const index = level === undefined ? -1 : Number(level.slice(1));
  return {
    topic: topic?.title ?? null,
    depth: rig.manifest.levels[index]?.label ?? null,
  };
}

/** The phase of a job, when it is a part of a build. */
export function phaseOf({ args }: Pick<JobRecord, "args">): string | undefined {
  return contentIdSchema.safeParse(args.phase).data;
}

function currentPart(
  parts: readonly BuildPart[],
  { children, history }: BuildSummaryInput,
): BuildProgress["part"] {
  const child = children().findLast((job) => phaseOf(job) !== undefined);
  const part = child && parts.find(({ id }) => id === phaseOf(child));
  if (!child || !part) return null;
  const { id, title, unit, index, of, done, total } = part;
  // Flashcards and comparisons can't be counted before their lessons exist.
  const count =
    unit === "lesson" || unit === "challenge"
      ? { done, total }
      : (history?.childProgress(child.id) ?? { done, total });
  return { id, title, unit, number: index, of, ...count };
}

function progressOf(rig: Rig, state: BuildState, input: BuildSummaryInput): BuildProgress {
  const { history, now } = input;
  const parts = partsOf(rig);
  const totals = buildTotals(rig);
  const missing: BuildProblem[] = unwrittenLessons(history?.problems(), rigCoverage(rig));
  const left = Object.values(totals).reduce((sum, { done, total }) => sum + total - done, 0);
  const working = now && names(rig, now.node, now.level);
  return {
    part: currentPart(parts, input),
    ...totals,
    now:
      state === "running" && now && working
        ? {
            action: now.action,
            topic: working.topic ?? now.scope.replace(/^[^:]+:/, ""),
            depth: working.topic === null ? null : working.depth,
            site: now.site ?? null,
            others: now.others,
          }
        : null,
    timeLeft:
      (state === "running" &&
        history &&
        // This build doesn't try again what it couldn't write.
        timeLeft({ finishedAt: history.finishedAt(), remaining: left - missing.length })) ||
      null,
    unwritten: missing.slice(0, MAX_UNWRITTEN).map(({ node, level, scope, code }) => {
      const { topic, depth } = names(rig, node, level ?? parseWorkScope(scope).level);
      return {
        node,
        topic: topic ?? node,
        depth: scope.endsWith("/scenarios") ? null : depth,
        reason: (Object.hasOwn(REASONS, code) && REASONS[code]) || "other",
      };
    }),
    unwrittenCount: missing.length,
    unfinished: parts.some(isOpen),
  };
}

/** A build as the app shows it. Totals always come from the course as it is now. */
export function summarizeBuild(input: BuildSummaryInput): BuildSummary | undefined {
  const { job, stored, latest, course, rig } = input;
  if (job.rigUuid === null) return undefined;
  const { state, reason, continuesAt } = currentBuildState(job.status, stored);
  return {
    id: job.id,
    rig: job.rigUuid,
    title: course?.title ?? job.rigId ?? "",
    origin: job.origin,
    state,
    reason: buildReasonSchema.safeParse(reason).data ?? null,
    continuesAt: state === "waiting" ? (continuesAt?.getTime() ?? null) : null,
    // A build paused for review had the pause on, whatever it was started with.
    pauseAfterPart: input.pauseAfterPart || (state === "paused" && reason === "review"),
    dismissed: stored?.dismissedAt != null,
    latest,
    startedAt: job.startedAt?.getTime() ?? null,
    endedAt: job.endedAt?.getTime() ?? null,
    contentAt: course?.indexedAt?.getTime() ?? null,
    progress:
      latest && course?.availability === "available" && rig ? progressOf(rig, state, input) : null,
  };
}
