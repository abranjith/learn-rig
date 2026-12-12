import { describe, expect, it } from "vitest";
import {
  CLAUDE_CODE_SUPPORTED_RANGE,
  isSupportedVersion,
  parseClaudeVersion,
} from "../../../src/adapters/claude-code/version.js";

describe("parseClaudeVersion", () => {
  it.each([
    ["2.1.327 (Claude Code)", "2.1.327"],
    ["2.1.327 (Claude Code)\n", "2.1.327"],
    ["2.1.327 (Claude Code)\r\n", "2.1.327"],
    ["10.0.0 (Claude Code)", "10.0.0"],
  ])("reads %j", (output, version) => {
    expect(parseClaudeVersion(output)).toBe(version);
  });

  it.each([
    "claude 2.1.327",
    "",
    "2.1.327 (Claude Code)\nwarning: something",
    "2.1 (Claude Code)",
    "v2.1.327 (Claude Code)",
    " 2.1.327 (Claude Code)",
    "2.1.327-beta (Claude Code)",
    "02.1.327 (Claude Code)",
  ])("refuses %j", (output) => {
    expect(parseClaudeVersion(output)).toBeNull();
  });
});

describe("isSupportedVersion", () => {
  it("names the spec's range", () => {
    expect(CLAUDE_CODE_SUPPORTED_RANGE).toBe(">=2.1.327 <2.2.0");
  });

  it.each([
    ["2.1.327", true],
    ["2.1.400", true],
    ["2.1.326", false],
    ["2.2.0", false],
    ["3.0.0", false],
    ["1.9.999", false],
    ["not-a-version", false],
  ])("%s → %s", (version, supported) => {
    expect(isSupportedVersion(version)).toBe(supported);
  });
});
