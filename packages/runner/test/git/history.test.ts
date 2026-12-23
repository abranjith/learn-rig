import { expect, it } from "vitest";
import { effectiveHistory, type RigCommit } from "../../src/git/history.js";

/** Commits oldest first, as `job[/parent][!target]`; "-" is a commit by hand. */
function history(...entries: string[]): RigCommit[] {
  return entries
    .map((entry, index) => {
      const [, job = "", parent, target] = /^([^/!]+)(?:\/([^!]+))?(?:!(.+))?$/.exec(entry) ?? [];
      return {
        commit: `${index}`,
        jobs: job === "-" ? [] : [job],
        parents: parent ? [parent] : [],
        reverts: target ? [target] : [],
      };
    })
    .reverse();
}
const left = (...entries: string[]) =>
  effectiveHistory(history(...entries))
    .map(({ commit }) => entries[Number(commit)])
    .reverse();

it.each([
  ["a job and its undo", ["a", "r!a"], []],
  ["an undo that was undone", ["a", "r!a", "s!r"], ["a"]],
  ["undone, back, undone again", ["a", "r!a", "s!r", "t!a"], []],
  ["a build", ["a/x", "b/x", "c", "r!x"], ["c"]],
  ["a build after one of its jobs", ["a/x", "b/x", "r!b", "s!x"], []],
  ["the undo of a build, undone", ["a/x", "b/x", "r!b", "s!x", "t!s"], ["a/x"]],
  ["commits by hand", ["-", "a", "r!a", "-"], ["-", "-"]],
])("counts only what still holds: %s", (_name, commits, expected) => {
  expect(left(...commits)).toEqual(expected);
});
