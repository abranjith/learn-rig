import { activityCopy } from "../../copy/activity.js";

export { cliCommand } from "../../copy/cli.js";

const labels: Readonly<Record<string, string>> = {
  next: activityCopy.writeTheNextPart,
  build: activityCopy.writeEveryPart,
  author: activityCopy.goDeeper,
  assess: activityCopy.addPractice,
  refresh: activityCopy.checkSourcesAgain,
  "bridge-add": activityCopy.addAComparison,
  review: activityCopy.markAsChecked,
  approve: activityCopy.approveOutline,
  revise: activityCopy.changeOutline,
  quiz: activityCopy.addPractice,
  revert: activityCopy.undo,
  new: activityCopy.createCourse,
  research: activityCopy.findSources,
  "plan-edit": activityCopy.changePlan,
  grade: activityCopy.checkAnswer,
};
const outcomes: Readonly<Record<number, string>> = {
  0: activityCopy.theTaskCompleted,
  1: activityCopy.theTaskFailed,
  2: activityCopy.invalidInput,
  3: activityCopy.prerequisites,
};

export function opLabel(op: string) {
  return Object.hasOwn(labels, op) ? (labels[op] ?? op) : op;
}

export function exitMeaning(code: number | null) {
  return code === null ? activityCopy.incomplete : (outcomes[code] ?? activityCopy.incomplete);
}
