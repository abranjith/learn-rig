import { describe, expect, it } from "vitest";
import {
  choicePayloadSchema,
  flashcardPayloadSchema,
  practiceItemSchema,
  scenarioPayloadSchema,
} from "../../src/index.js";

const choice = {
  prompt: "Pick one",
  options: [
    { id: "a", text: "A" },
    { id: "b", text: "B" },
  ],
  answer: ["a"],
  explanation: "Because.",
};

const scenario = {
  title: "T",
  prompt: "P",
  template: [{ id: "s", label: "S", guidance: "G" }],
  rubric: {
    dimensions: [{ id: "d", label: "D", properties: [{ id: "p", text: "x", points: 2 }] }],
    passPoints: 1,
  },
  reference: "R",
};

describe("practice item envelope", () => {
  const base = {
    id: "q1",
    kind: "choice",
    role: "follow_up",
    level: "L0",
    tests: "b1",
    payload: {},
  };

  it("accepts a follow-up and leaves the payload to its kind", () => {
    expect(practiceItemSchema.safeParse(base).success).toBe(true);
  });

  it.each([
    ["an unknown role", { ...base, role: "quiz" }],
    ["an unknown key", { ...base, colour: "red" }],
    ["a bad level", { ...base, level: "L9" }],
    ["a bad id", { ...base, id: "Q 1" }],
    ["a non-object payload", { ...base, payload: "x" }],
  ])("rejects %s", (_name, item) => {
    expect(practiceItemSchema.safeParse(item).success).toBe(false);
  });
});

describe("choice payload", () => {
  it("accepts single and multiple answers", () => {
    expect(choicePayloadSchema.safeParse(choice).success).toBe(true);
    expect(choicePayloadSchema.safeParse({ ...choice, answer: ["a", "b"] }).success).toBe(true);
  });

  it.each([
    ["one option", { ...choice, options: [{ id: "a", text: "A" }] }],
    ["seven options", { ...choice, options: "abcdefg".split("").map((id) => ({ id, text: id })) }],
    ["an empty answer", { ...choice, answer: [] }],
    ["an empty prompt", { ...choice, prompt: "" }],
    ["no explanation", { prompt: choice.prompt, options: choice.options, answer: choice.answer }],
    ["an option without text", { ...choice, options: [{ id: "a" }, { id: "b", text: "B" }] }],
  ])("rejects %s", (_name, payload) => {
    expect(choicePayloadSchema.safeParse(payload).success).toBe(false);
  });
});

describe("flashcard payload", () => {
  it("needs a front and a back, nothing more", () => {
    expect(flashcardPayloadSchema.safeParse({ front: "f", back: "b" }).success).toBe(true);
    expect(flashcardPayloadSchema.safeParse({ front: "f" }).success).toBe(false);
    expect(flashcardPayloadSchema.safeParse({ front: "f", back: "b", hint: "h" }).success).toBe(
      false,
    );
  });
});

describe("scenario payload", () => {
  it("accepts a rubric of dimensions and properties", () => {
    expect(scenarioPayloadSchema.safeParse(scenario).success).toBe(true);
  });

  it.each([
    [
      "a dimension with no properties",
      {
        ...scenario,
        rubric: { ...scenario.rubric, dimensions: [{ id: "d", label: "D", properties: [] }] },
      },
    ],
    [
      "a rubric with no dimensions",
      { ...scenario, rubric: { ...scenario.rubric, dimensions: [] } },
    ],
    [
      "zero points",
      {
        ...scenario,
        rubric: {
          ...scenario.rubric,
          dimensions: [{ id: "d", label: "D", properties: [{ id: "p", text: "x", points: 0 }] }],
        },
      },
    ],
    ["fractional pass points", { ...scenario, rubric: { ...scenario.rubric, passPoints: 1.5 } }],
    ["an empty template", { ...scenario, template: [] }],
    ["no reference", { ...scenario, reference: "" }],
  ])("rejects %s", (_name, payload) => {
    expect(scenarioPayloadSchema.safeParse(payload).success).toBe(false);
  });
});
