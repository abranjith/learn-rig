import { describe, expect, it } from "vitest";
import { type Rig, recordsInUse } from "../../src/index.js";
import { course, lesson, webRecord } from "../helpers/course.js";
import { check, edit, paperRigFiles } from "../helpers/rig-files.js";

const plainUse = (rig: Rig, topic: string) =>
  Object.fromEntries(
    [...(recordsInUse(rig).get(topic) ?? [])].map(([id, lessons]) => [
      id,
      lessons.map(({ level }) => level),
    ]),
  );

describe("recordsInUse", () => {
  it("covers steps, cheat-sheet rows, comparison rows and the front matter", async () => {
    const { result } = await check(await paperRigFiles("aws-mini"));
    const use = plainUse(result.rig as Rig, "vpc-basics");
    expect(Object.keys(use).sort()).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    // Only the comparison names s5, and the topic's first lesson leads to it.
    expect(use.s5).toEqual(["L0"]);
  });

  it("counts each lesson once, and a source that only the front matter lists", async () => {
    const rig = await course({
      files: {
        "nodes/soil/sources.yaml": JSON.stringify({
          records: ["s1", "s2", "s3"].map((id) => webRecord(id, "https://example.org/a")),
        }),
        "nodes/soil/L0.md": lesson(["s1"], ["s1", "s2"]),
        "nodes/soil/L1.md": lesson(["s1"]),
      },
    });
    expect(plainUse(rig, "soil")).toEqual({ s1: ["L0", "L1"], s2: ["L0"] });
  });

  it("counts a retired topic too", async () => {
    const files = edit(
      await paperRigFiles("aws-mini"),
      "curriculum.yaml",
      "title: EC2 instances\n",
      "title: EC2 instances\n        retired: true\n",
    );
    const { result } = await check(files);
    expect(Object.keys(plainUse(result.rig as Rig, "instance-basics"))).not.toEqual([]);
  });
});
