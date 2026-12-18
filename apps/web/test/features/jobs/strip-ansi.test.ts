import { expect, it } from "vitest";
import { stripAnsi } from "../../../src/features/jobs/strip-ansi.js";

it.each([
  ["plain\ntext\t!", "plain\ntext\t!"],
  ["\x1b[31merror\x1b[0m\x1b[2K\x1b[2A", "error"],
  ["\x1b]8;;https://example.invalid\x1b\\text\x1b]8;;\x1b\\", "text"],
  ["\x1b]0;title\x07\x1b(B\x1b7visible", "visible"],
  ["first\rsecond\rlast\r\nnext\n", "last\nnext\n"],
  ["\x9b31mC1 controls\x9b0m", "C1 controls"],
  ["ready\x1b]8;;https://example.invalid", "ready"],
])("converts %j to plain text", (input, expected) => {
  expect(stripAnsi(input)).toBe(expected);
});
