import type { WorkAction } from "@learn-rig/contract";

type Name = string | number;
const plural = (n: Name, one: string, many = `${one}s`) => (Number(n) === 1 ? one : many);
const untilWritten = "until the lessons are written";
const openTask = "Open the task to see what happened, then try again.";
const savedIsKept = "Everything saved so far is kept.";

/** What the running build, or one task, is doing now. */
const now: Record<WorkAction, (topic: Name, site?: Name) => string> = {
  reading: (topic, site) =>
    site === undefined ? `Reading sources for ${topic}` : `Reading ${site} for ${topic}`,
  writing: (topic) => `Writing ${topic}`,
  checking: (topic) => `Checking ${topic}`,
  retrying: (topic) => `Trying ${topic} again`,
  saving: (topic) => `Saving ${topic}`,
};

export const buildCopy = {
  heading: {
    running: "Writing your course",
    waiting: "Waiting to continue",
    paused: "Paused",
    stopped: "The build stopped",
    finished: "Your course is ready, with a few gaps",
  },
  state: {
    running: "Running",
    waiting: "Waiting",
    paused: "Paused",
    stopped: "Stopped",
    finished: "Finished",
  },
  part: (number: number, of: number) => `Stage ${number} of ${of}`,
  lessons: (done: number, total: number) => `${done} of ${total} ${plural(total, "lesson")}`,
  challenges: (done: number, total: number) => `${done} of ${total} ${plural(total, "challenge")}`,
  flashcards: (done: number, total: number) =>
    `Flashcards for ${done} of ${total} ${plural(total, "topic")}`,
  comparisons: (done: number, total: number) =>
    `Comparisons for ${done} of ${total} ${plural(total, "lesson")}`,
  /** `max` is the shorter side of "Less than 5 minutes" when `min` is 0. */
  minutesLeft: (min: number, max: number) =>
    min === 0
      ? `Less than ${max} minutes ${untilWritten}`
      : min === max
        ? `About ${max} ${plural(max, "minute")} ${untilWritten}`
        : `About ${min} to ${max} minutes ${untilWritten}`,
  hoursLeft: (min: number, max: number) =>
    min === max
      ? `About ${max} ${plural(max, "hour")} ${untilWritten}`
      : `About ${min} to ${max} hours ${untilWritten}`,

  now,
  more: (text: Name, others: number) => `${text} · ${others} more in progress`,
  betweenParts: "Getting the next stage ready",

  waitingUntil: (time: Name) =>
    `Your agent has reached its usage limit. Writing continues by itself at ${time}. Keep learn-rig open.`,
  waitingUntilDay: (day: Name, time: Name) =>
    `Your agent has reached its usage limit. Writing continues by itself on ${day} at ${time}. Keep learn-rig open.`,
  reason: {
    course_busy:
      "Another task is using this course. Writing continues by itself when that task is done.",
    review: "This stage is ready to read. Continue when you're happy with it.",
    usage_limit: "Your agent has reached its usage limit. Continue when it's available again.",
    spending_limit: "The build reached the limit you set. Continue to allow the same amount again.",
    repeated_failures:
      "Five lessons in a row couldn't be written. Open the task to see why, then continue.",
    cancelled: `You stopped this build. ${savedIsKept}`,
    interrupted: `The build ended early, for example because the computer shut down. ${savedIsKept}`,
    approval_failed:
      "The plan couldn't be approved, so nothing was written. Open the task to see why.",
    other: `Something went wrong. ${openTask}`,
  },
  unwrittenHeading: (n: number) => `${n} ${plural(n, "lesson")} couldn't be written`,
  unwritten: {
    checks: "It didn't pass the checks.",
    budget: "It needed more work than one lesson is allowed.",
    source: "One of its sources is missing.",
    earlier_lesson: "It builds on a lesson that couldn't be written.",
    other: "Open the task for details.",
  },
  andMore: (n: number) => `And ${n} more`,

  continue: "Continue",
  tryAgain: "Try these again",
  stop: "Stop building",
  openTask: "Open task",
  hide: "Hide this",
  pauseAfterPart: "Pause after each stage so I can review it",
  stopTitle: "Stop building?",
  stopBody:
    "Lessons saved so far are kept. The lesson being written now is lost. You can continue later.",
  keepBuilding: "Keep building",
  terminal: "This build runs in a terminal. Press Ctrl+C there to stop it.",
  notify: "Tell me when it finishes, pauses or stops",
  notificationsBlocked:
    "Your browser blocks notifications for this page. Allow them in your browser's settings, then try again.",

  chipProgress: (done: number, total: number) => `${done} of ${total}`,
  chipMany: (n: number) => `${n} builds`,
  chipRunningName: (course: Name, done: number, total: number) =>
    `Building ${course}: ${done} of ${total} ${plural(total, "lesson")}`,
  chipWaitingName: (course: Name) => `${course} is waiting to continue`,
  chipPausedName: (course: Name) => `${course} is paused`,
  chipManyName: (n: number) => `${n} builds. Open Activity.`,
  hidePaused: (course: Name) => `Hide the paused build of ${course}`,

  finished: (course: Name) => `${course} is ready to study.`,
  finishedWithGaps: (course: Name, n: number) =>
    `${course} is ready. ${n} ${plural(n, "lesson")} couldn't be written.`,
  pausedForReview: (course: Name) => `${course}: a stage is ready for you to read.`,
  pausedForUsage: (course: Name) =>
    `${course} is paused because your agent reached its usage limit.`,
  pausedForSpending: (course: Name) =>
    `${course} is paused because the build reached the limit you set.`,
  stopped: (course: Name) => `${course} stopped building. Open it to see why.`,
  openCourse: "Open course",
  openCourseHint: "Press F8 to open the course.",
  notificationTitle: "Learn",

  parts: "Stages",
  partOf: "Part of",
  keepEverything: "Keep everything",
  undoBuild: "Undo this build",
  undoTitle: "Undo this build?",
  undoBody:
    "This removes everything this build wrote. Lessons from an earlier build stay. It stops if something else changed the same files since.",
};
