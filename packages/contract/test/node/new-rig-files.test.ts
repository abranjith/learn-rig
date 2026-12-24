import { join } from "node:path";
import { expect, it } from "vitest";
import { isReusableRigFolder, newRigWorkDir } from "../../src/node/index.js";

it.each([
  [[], true],
  [[".git"], true],
  [[".git", "rig.yaml"], false],
  [["notes.txt"], false],
])("a folder with %j can become a course: %s", (entries, reusable) => {
  expect(isReusableRigFolder(entries)).toBe(reusable);
});

it("names the work folder after the job", () => {
  const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
  expect(newRigWorkDir("tmp", id)).toBe(join("tmp", `learn-rig-new-${id}`));
});
