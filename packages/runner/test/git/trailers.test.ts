import { describe, expect, it } from "vitest";
import {
  formatCommitMessage,
  formatTrailers,
  parseTrailers,
  TrailerError,
} from "../../src/git/trailers.js";

describe("trailers", () => {
  it("formats in a fixed order regardless of input order", () => {
    expect(
      formatTrailers({
        "Rig-Model": "agent-default",
        "Rig-Job": "01J",
        "Rig-Op": "author",
        "Rig-Scope": "node:a/L0",
        "Rig-Op-Version": "1.1.0",
      }),
    ).toBe(
      "Rig-Op: author\nRig-Op-Version: 1.1.0\nRig-Job: 01J\nRig-Scope: node:a/L0\nRig-Model: agent-default",
    );
  });

  it.each(["a\nb", "a\rb", "", "  "])("refuses the value %j", (value) => {
    expect(() => formatTrailers({ "Rig-Op": value })).toThrow(TrailerError);
  });

  it("builds a commit message with a blank line before the trailers", () => {
    expect(formatCommitMessage("rig review: rig", { "Rig-Op": "review" })).toBe(
      "rig review: rig\n\nRig-Op: review\n",
    );
    expect(formatCommitMessage("only\nfirst line", {})).toBe("only\n");
    expect(() => formatCommitMessage("  ", {})).toThrow(TrailerError);
  });

  it("parses Rig trailers, case-insensitively, ignoring others", () => {
    expect(
      parseTrailers("rig-op: review\nSigned-off-by: x\nRig-Reverts: 01ABC\nRig-Op: second\n"),
    ).toEqual({ "Rig-Op": "review", "Rig-Reverts": "01ABC" });
  });

  it("round-trips", () => {
    const trailers = {
      "Rig-Op": "revert",
      "Rig-Op-Version": "1.0.0",
      "Rig-Job": "01JOB",
      "Rig-Scope": "job:01OLD",
      "Rig-Reverts": "01OLD",
    };
    expect(parseTrailers(formatTrailers(trailers))).toEqual(trailers);
  });
});
