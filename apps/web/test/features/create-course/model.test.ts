import { describe, expect, it } from "vitest";
import {
  buildNewRigRequest,
  type CourseForm,
  courseId,
  draftOf,
  EMPTY_FORM,
  type FieldErrors,
  formFromDraft,
  isDraftOf,
  mapServerIssues,
  parseLines,
  suggestCourseId,
  toSite,
} from "../../../src/features/create-course/model.js";
import { options } from "./fixture.js";

const form = (changes: Partial<CourseForm> = {}): CourseForm => ({
  ...EMPTY_FORM,
  topic: "Brewing Green Tea",
  gitConsent: true,
  ...changes,
});
function errorsOf(changes: Partial<CourseForm>, with_ = options): FieldErrors {
  const built = buildNewRigRequest(form(changes), with_);
  return "errors" in built ? built.errors : {};
}
function requestOf(changes: Partial<CourseForm>, with_ = options) {
  const built = buildNewRigRequest(form(changes), with_);
  if ("errors" in built) throw new Error(JSON.stringify(built.errors));
  return built.request;
}

describe("the short name", () => {
  it.each([
    ["Brewing Green Tea", "brewing-green-tea"],
    ["  Café crème! ", "cafe-creme"],
    ["日本語", ""],
    ["", ""],
    ["C++ & Rust", "c-rust"],
    ["a".repeat(80), "a".repeat(64)],
    [`${"a".repeat(63)} b`, "a".repeat(63)],
    // Windows can't have a folder with this name.
    ["CON", "con-2"],
  ])("of %j is %j", (topic, id) => {
    expect(suggestCourseId(topic, [])).toBe(id);
  });

  it("counts on when it is taken, and stays short enough", () => {
    expect(suggestCourseId("Tea", ["tea"])).toBe("tea-2");
    expect(suggestCourseId("Tea", ["tea", "tea-2"])).toBe("tea-3");
    const long = "a".repeat(64);
    expect(suggestCourseId(long, [long])).toBe(`${"a".repeat(62)}-2`);
  });

  it("follows the topic until it is edited", () => {
    expect(courseId(form(), options)).toBe("brewing-green-tea");
    expect(courseId(form({ id: "" }), options)).toBe("");
  });

  it.each([
    ["", "Use lowercase letters and digits joined by hyphens."],
    ["Green Tea", "Use lowercase letters and digits joined by hyphens."],
    ["../tea", "Use lowercase letters and digits joined by hyphens."],
    ["nul", "This name can't be used for a folder. Choose another."],
    ["taken", "You already have a course or folder with this name. Choose another."],
  ])("%j is refused", (id, text) => {
    expect(errorsOf({ id })).toEqual({ id: text });
  });
});

it("reads one entry from each line, once", () => {
  expect(parseLines(" a \r\n\n b\na")).toEqual(["a", "b"]);
});

it.each([
  ["Docs.Example.com", "docs.example.com"],
  ["https://docs.example.com/x?y", "docs.example.com"],
  ["docs.example.com/", "docs.example.com"],
  ["not a site", undefined],
  ["https://", undefined],
  ["localhost", undefined],
])("the site in %j is %j", (line, site) => {
  expect(toSite(line)).toBe(site);
});

describe("the request", () => {
  it("holds only what was filled in", () => {
    expect(requestOf({ goal: "  " }, { ...options, needsGitConsent: false })).toEqual({
      id: "brewing-green-tea",
      topic: "Brewing Green Tea",
      sources: [],
      preferSites: [],
      avoidSites: [],
      startPages: [],
      gitConsent: false,
      flags: {},
    });
  });

  it("holds every answer", () => {
    expect(
      requestOf({
        goal: " Brew it well ",
        prior: "Black tea",
        time: "An hour",
        compare: "Coffee",
        id: "tea",
        sources: ["notes"],
        preferSites: "https://Tea.example.org/guide\ntea.example.org",
        avoidSites: "ads.example.com",
        startPages: "https://tea.example.org/start#top",
        model: " sonnet ",
        limit: "2.5",
      }),
    ).toEqual({
      id: "tea",
      topic: "Brewing Green Tea",
      goal: "Brew it well",
      prior: "Black tea",
      time: "An hour",
      compare: "Coffee",
      sources: ["notes"],
      preferSites: ["tea.example.org"],
      avoidSites: ["ads.example.com"],
      startPages: ["https://tea.example.org/start"],
      gitConsent: true,
      flags: { model: "sonnet", maxTotalUsd: 2.5 },
    });
  });

  const many = (entry: (n: number) => string) =>
    Array.from({ length: 21 }, (_, n) => entry(n)).join("\n");
  it.each<[Partial<CourseForm>, FieldErrors]>([
    [{ topic: " ", id: "tea" }, { topic: "Say what you want to learn." }],
    [{ goal: "a".repeat(501) }, { goal: "Use at most 500 characters." }],
    [{ compare: "a".repeat(201) }, { compare: "Use at most 200 characters." }],
    [{ sources: ["gone"] }, { sources: "One of these sources is no longer set up. Choose again." }],
    [
      { preferSites: "tea.example.org\nnot a site" },
      { preferSites: "“not a site” isn't a site. Use a name like docs.example.com." },
    ],
    [{ avoidSites: many((n) => `site${n}.example.org`) }, { avoidSites: "Use at most 20." }],
    [
      { preferSites: "tea.example.org", avoidSites: "ads.example.com\nexample.org" },
      { avoidSites: "“example.org” is also a site to use. Take it out of one of the lists." },
    ],
    [
      { startPages: "http://tea.example.org" },
      {
        startPages:
          "“http://tea.example.org” isn't a page the app can open. Use a full address that starts with https.",
      },
    ],
    [
      { startPages: many((n) => `https://tea.example.org/${n}`) },
      { startPages: "Use at most 20." },
    ],
    [{ model: "--in=x" }, { model: "This isn't a model name. Check it, or leave this empty." }],
    [{ limit: "0" }, { limit: "Enter an amount above 0." }],
    [{ limit: "-1" }, { limit: "Enter an amount above 0." }],
    [{ limit: "abc" }, { limit: "Enter an amount above 0." }],
    [{ limit: "5000" }, { limit: "Use at most 1000." }],
    [
      { gitConsent: false },
      {
        gitConsent:
          "Tick this box to create the course. Without it, changes can't be saved or undone.",
      },
    ],
  ])("%j needs a change", (changes, errors) => {
    expect(errorsOf(changes)).toEqual(errors);
  });
});

describe("a refusal by the server", () => {
  const issue = (path: string) => [{ path, message: "private" }];
  it.each([
    ["course_id_taken", "id", { id: expect.stringContaining("already have") }],
    ["git_consent_required", "gitConsent", { gitConsent: expect.stringContaining("Tick") }],
    ["source_not_registered", "sources.1", { sources: expect.stringContaining("no longer") }],
    ["invalid_request", "flags.maxTotalUsd", { limit: "Text" }],
    ["invalid_request", "flags.model", { model: "Text" }],
  ])("%s at %s goes to its field", (code, path, errors) => {
    expect(mapServerIssues({ code, issues: issue(path) }, "Text")).toEqual(errors);
  });

  it("belongs to no field without a known path", () => {
    expect(mapServerIssues({ code: "too_many_jobs", issues: [] }, "Text")).toBeUndefined();
    expect(mapServerIssues({ code: "x", issues: issue("other") }, "Text")).toBeUndefined();
  });
});

describe("the draft", () => {
  it("comes back without the consent", () => {
    const filled = form({ id: "tea", sources: ["notes"], limit: "2" });
    const saved = JSON.parse(JSON.stringify(draftOf(filled)));
    expect("gitConsent" in saved).toBe(false);
    expect(formFromDraft({ ...saved, gitConsent: true })).toEqual({ ...filled, gitConsent: false });
  });

  it.each([null, "text", 3, [], { topic: 4, sources: "x", id: 1 }])("survives %j", (draft) => {
    expect(formFromDraft(draft)).toEqual(EMPTY_FORM);
  });

  it("belongs to the task it was sent for", () => {
    expect(isDraftOf(draftOf(form(), "tea"), "tea")).toBe(true);
    expect(isDraftOf(draftOf(form(), "tea"), "other")).toBe(false);
    expect(isDraftOf(draftOf(form()), "tea")).toBe(false);
    expect(isDraftOf(null, undefined)).toBe(false);
  });
});
