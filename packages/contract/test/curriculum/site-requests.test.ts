import { describe, expect, it } from "vitest";
import { siteRequests, siteRequestViewSchema } from "../../src/index.js";
import { type CourseOptions, course, plannedPage } from "../helpers/course.js";

const sources = (requests: readonly object[], planned: readonly object[] = []) =>
  JSON.stringify({ records: [], planned, requests });
const site = (host: string, depth = "L0", reason = "Charts.") => ({ site: host, reason, depth });
const asked = (files: Record<string, string>, options: CourseOptions = {}) =>
  course({
    status: "approved",
    files,
    lessons: { soil: [0, 1], water: [0] },
    ...options,
  });
const brief = (views: ReturnType<typeof siteRequests>) =>
  views.map(({ target, state, lessons }) => [
    target.type === "site" ? target.host : target.url,
    state,
    lessons.map(({ node, level, written }) => `${node} ${level}${written ? "" : " unwritten"}`),
  ]);

describe("siteRequests", () => {
  it("groups the requests of topics and depths by site", async () => {
    const rig = await asked({
      "nodes/water/sources.yaml": sources([site("b.example.net"), site("a.example.net")]),
      "nodes/soil/sources.yaml": sources([site("b.example.net", "L1"), site("b.example.net")]),
    });
    const views = siteRequests(rig);
    expect(brief(views)).toEqual([
      ["a.example.net", "open", ["water L0"]],
      ["b.example.net", "open", ["soil L0", "soil L1", "water L0"]],
    ]);
    expect(views[0]?.lessons[0]).toMatchObject({ title: "Topic water", reason: "Charts." });
    for (const view of views) expect(siteRequestViewSchema.parse(view)).toEqual(view);
  });

  it("is ready below an allowed site, and leaves out lessons the next build writes", async () => {
    const rig = await asked(
      {
        "nodes/soil/sources.yaml": sources([site("a.example.net"), site("z.example.org")]),
        "nodes/seeds/sources.yaml": sources([site("a.example.net")]),
      },
      { domains: ["example.net"] },
    );
    expect(brief(siteRequests(rig))).toEqual([
      ["z.example.org", "open", ["soil L0"]],
      ["a.example.net", "ready", ["soil L0"]],
    ]);
  });

  it("never shows a site the course avoids", async () => {
    const rig = await asked(
      { "nodes/soil/sources.yaml": sources([site("a.example.net")]) },
      { avoid: ["example.net"] },
    );
    expect(siteRequests(rig, [{ node: "water", ...site("b.example.net") }])).toEqual([]);
  });

  it("adds the requests of failed lessons while the site is open", async () => {
    const logged = [
      { node: "seeds", ...site("a.example.net") },
      { node: "soil", ...site("a.example.net") },
      { node: "gone", ...site("a.example.net") },
    ];
    const files = { "nodes/soil/sources.yaml": sources([site("a.example.net")]) };
    expect(brief(siteRequests(await asked(files), logged))).toEqual([
      ["a.example.net", "open", ["soil L0", "seeds L0 unwritten"]],
    ]);
    const allowed = await asked(files, { domains: ["a.example.net"] });
    expect(brief(siteRequests(allowed, logged))).toEqual([["a.example.net", "ready", ["soil L0"]]]);
  });

  it("lists a page once for each topic, ready once it is planned there", async () => {
    const url = "https://a.example.net/x";
    const page = { page: url, reason: "Details.", depth: "L0" };
    const rig = await asked({
      "nodes/soil/sources.yaml": sources([page], [plannedPage(url, "x")]),
      "nodes/water/sources.yaml": sources([page]),
    });
    expect(brief(siteRequests(rig))).toEqual([
      [url, "open", ["water L0"]],
      [url, "ready", ["soil L0"]],
    ]);
  });

  it("is empty for a course without requests", async () => {
    expect(siteRequests(await course())).toEqual([]);
  });
});
