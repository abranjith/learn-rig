import { describe, expect, it } from "vitest";
import { newAnswersFileSchema, newRigOptionsSchema, newRigRequestSchema } from "../../src/index.js";

const minimal = { id: "green-tea", topic: "Brewing green tea" };
const full = {
  ...minimal,
  goal: "Brew a good cup",
  prior: "Black tea",
  time: "Two hours a week",
  compare: "Coffee",
  sources: ["my-notes", "library"],
  preferSites: ["docs.example.com"],
  avoidSites: ["bad.example.net"],
  startPages: ["https://docs.example.com/start#first"],
  gitConsent: true,
  flags: { model: "some-model", maxTotalUsd: 12.5 },
};
const paths = (input: unknown) =>
  newRigRequestSchema.safeParse(input).error?.issues.map(({ path }) => path.join(".")) ?? [];

describe("newRigRequestSchema", () => {
  it("fills in what a minimal request leaves out", () => {
    expect(newRigRequestSchema.parse(minimal)).toEqual({
      ...minimal,
      sources: [],
      preferSites: [],
      avoidSites: [],
      startPages: [],
      gitConsent: false,
      flags: {},
    });
  });

  it("keeps a full request, without the fragment of a page", () => {
    expect(newRigRequestSchema.parse(full)).toEqual({
      ...full,
      startPages: ["https://docs.example.com/start"],
    });
  });

  it("trims answers", () => {
    expect(newRigRequestSchema.parse({ ...minimal, topic: "  Tea \n" }).topic).toBe("Tea");
  });

  it.each([
    ["an empty topic", { topic: "   " }, "topic"],
    ["a long topic", { topic: "a".repeat(501) }, "topic"],
    ["a NUL", { goal: "a\0b" }, "goal"],
    ["an empty goal", { goal: "" }, "goal"],
    ["a long comparison", { compare: "a".repeat(201) }, "compare"],
    ["capitals in the name", { id: "Tea" }, "id"],
    ["a leading hyphen", { id: "-tea" }, "id"],
    ["a device name", { id: "con" }, "id"],
    ["a device name with a digit", { id: "lpt1" }, "id"],
    ["a long name", { id: "a".repeat(65) }, "id"],
    ["a page without encryption", { startPages: ["http://a.example/"] }, "startPages.0"],
    ["a page with a user name", { startPages: ["https://me@a.example/"] }, "startPages.0"],
    [
      "21 pages",
      { startPages: Array.from({ length: 21 }, (_, n) => `https://a.example/${n}`) },
      "startPages",
    ],
    ["an address as a site", { preferSites: ["https://x.example"] }, "preferSites.0"],
    ["a source with a folder", { sources: [{ id: "notes", root: "/x" }] }, "sources.0"],
    ["no spending", { flags: { maxTotalUsd: 0 } }, "flags.maxTotalUsd"],
    ["a flag as the model", { flags: { model: "--dangerous" } }, "flags.model"],
    ["an unknown flag", { flags: { concurrency: 8 } }, "flags"],
    [
      "a site both preferred and avoided",
      { preferSites: ["a.example"], avoidSites: ["b.example", "a.example"] },
      "avoidSites.1",
    ],
    [
      "a page on an avoided site",
      { startPages: ["https://docs.a.example/x"], avoidSites: ["a.example"] },
      "avoidSites.0",
    ],
  ])("refuses %s", (_name, change, path) => {
    expect(paths({ ...minimal, ...change })).toEqual([path]);
  });

  it("accepts the longest name and answers", () => {
    expect(paths({ id: "a".repeat(64), topic: "a".repeat(500), compare: "a".repeat(200) })).toEqual(
      [],
    );
    expect(paths({ ...minimal, id: "console" })).toEqual([]);
  });

  it.each(["dir", "path", "in", "command", "args"])("refuses the extra key %s", (key) => {
    expect(newRigRequestSchema.safeParse({ ...minimal, [key]: "x" }).success).toBe(false);
  });
});

describe("newAnswersFileSchema", () => {
  const { id: _id, gitConsent: _consent, flags: _flags, ...answers } = full;
  it("holds the answers only", () => {
    expect(newAnswersFileSchema.parse(answers).topic).toBe(full.topic);
    for (const extra of [{ id: "tea" }, { gitConsent: true }, { flags: {} }])
      expect(newAnswersFileSchema.safeParse({ ...answers, ...extra }).success).toBe(false);
  });
});

it("options drop everything about a source but its id and type", () => {
  const options = {
    library: { path: "/courses", state: "ready" },
    needsGitConsent: true,
    sources: [{ id: "notes", type: "local", root: "/private" }],
    takenIds: ["tea"],
  };
  expect(newRigOptionsSchema.parse(options).sources).toEqual([{ id: "notes", type: "local" }]);
});
