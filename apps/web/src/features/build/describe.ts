import type { BuildProgress, BuildSummary } from "@learn-rig/contract";
import { buildCopy, taskLabel } from "../../copy/index.js";

const REASONS: Readonly<Record<string, readonly string[]>> = {
  paused: ["review", "usage_limit", "spending_limit"],
  stopped: ["repeated_failures", "cancelled", "interrupted", "approval_failed"],
};

/** Why a build is in its state, in the learner's words. Nothing while it runs or has finished. */
export function reasonText(
  { state, reason, continuesAt }: Pick<BuildSummary, "state" | "reason" | "continuesAt">,
  now = new Date(),
): string | undefined {
  if (state === "running" || state === "finished") return undefined;
  if (state === "waiting") {
    if (reason === "course_busy") return buildCopy.reason.course_busy;
    if (continuesAt === null) return buildCopy.reason.usage_limit;
    const at = new Date(continuesAt);
    const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return at.toDateString() === now.toDateString()
      ? buildCopy.waitingUntil(time)
      : buildCopy.waitingUntilDay(
          at.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }),
          time,
        );
  }
  const known = reason !== null && REASONS[state]?.includes(reason);
  return buildCopy.reason[known ? (reason as keyof typeof buildCopy.reason) : "other"];
}

/** The bar covers lessons and challenges; a part of another kind gets a line of its own. */
export function progressText({ part, lessons, challenges }: BuildProgress) {
  const counted = [buildCopy.lessons(lessons.done, lessons.total)];
  if (part) counted.unshift(buildCopy.part(part.number, part.of));
  if (challenges.total > 0) counted.push(buildCopy.challenges(challenges.done, challenges.total));
  return {
    done: lessons.done + challenges.done,
    total: lessons.total + challenges.total,
    text: counted.join(" · "),
    detail:
      part?.unit === "card"
        ? buildCopy.flashcards(part.done, part.total)
        : part?.unit === "bridge"
          ? buildCopy.comparisons(part.done, part.total)
          : undefined,
  };
}

export function timeLeftText({ timeLeft }: BuildProgress): string | undefined {
  if (!timeLeft) return undefined;
  const { unit, min, max } = timeLeft;
  return unit === "minutes" ? buildCopy.minutesLeft(min, max) : buildCopy.hoursLeft(min, max);
}

export function unwrittenProblems({ unwritten, unwrittenCount }: BuildProgress) {
  return {
    title: buildCopy.unwrittenHeading(unwrittenCount),
    items: unwritten.map(({ node, topic, depth, reason }, index) => ({
      id: `${node}-${index}`,
      label: taskLabel(topic, topic, depth ?? undefined),
      reason: buildCopy.unwritten[reason],
    })),
    more:
      unwrittenCount > unwritten.length
        ? buildCopy.andMore(unwrittenCount - unwritten.length)
        : undefined,
  };
}

/** What to say when a build has ended or paused; undefined while it goes on. */
export function endedText({ state, reason, title, progress }: BuildSummary): string | undefined {
  const gaps = progress?.unwrittenCount ?? 0;
  switch (state) {
    case "finished":
      return gaps > 0 ? buildCopy.finishedWithGaps(title, gaps) : buildCopy.finished(title);
    case "paused":
      return reason === "usage_limit"
        ? buildCopy.pausedForUsage(title)
        : reason === "spending_limit"
          ? buildCopy.pausedForSpending(title)
          : buildCopy.pausedForReview(title);
    case "stopped":
      return buildCopy.stopped(title);
    default:
      return undefined;
  }
}

/** Whether there is something to show or do about this build. */
export function hasBuildPanel(build: BuildSummary | undefined): build is BuildSummary {
  if (!build?.latest) return false;
  const { state, progress } = build;
  switch (state) {
    case "running":
    case "waiting":
      return true;
    case "paused":
      return progress?.unfinished !== false;
    case "stopped":
      return progress?.unfinished === true;
    case "finished":
      return (progress?.unwrittenCount ?? 0) > 0;
  }
}

/** Whether the panel offers Continue or Try these again. */
export const canContinue = (build: BuildSummary | undefined) =>
  hasBuildPanel(build) && build.state !== "running" && build.state !== "waiting";
