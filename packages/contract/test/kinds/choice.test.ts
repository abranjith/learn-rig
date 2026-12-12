import { describe, expect, it } from "vitest";
import { type ChoicePayload, gradeChoice } from "../../src/index.js";

const payload = (answer: string[]): ChoicePayload => ({
  prompt: "p",
  options: ["a", "b", "c"].map((id) => ({ id, text: id })),
  answer,
  explanation: "e",
});

describe("gradeChoice", () => {
  it.each([
    [["a"], ["a"], true],
    [["a"], ["b"], false],
    [["a"], [], false],
    [["a", "b"], ["b", "a"], true],
    [["a", "b"], ["a"], false],
    [["a", "b"], ["a", "b", "c"], false],
    [["a"], ["a", "a"], true],
    [["a"], ["z"], false],
  ])("answer %j, chosen %j → %s", (answer, chosen, correct) => {
    expect(gradeChoice(payload(answer), chosen)).toEqual({ correct });
  });
});
