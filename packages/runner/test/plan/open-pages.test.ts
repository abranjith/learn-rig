import { jobLogEventSchema } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import { openPages, type PageToOpen } from "../../src/plan/open-pages.js";
import { html, pageWeb } from "../helpers/course-repo.js";

const NOW = "2026-12-23T12:00:00.000Z";
const A = "https://example.org/a";

async function open(
  pages: readonly PageToOpen[],
  web: ReturnType<typeof pageWeb>,
  options: { blocked?: string[]; signal?: AbortSignal } = {},
) {
  const events: object[] = [];
  const results = await openPages(
    pages,
    { openPage: (url) => web.openPage(url, { blocked: options.blocked ?? [] }) },
    {
      taskId: "plan-edit",
      clock: () => new Date(NOW),
      log: (event) => events.push(event),
      signal: options.signal,
    },
  );
  return { results, events };
}
const one = (url: string, ...topics: string[]) => ({ url, topics });

describe("openPages", () => {
  it("gives the final address, the page's title and date, and the length of its text", async () => {
    const body = html("Soil <b>&amp; you</b>").replace(
      "<head>",
      '<head><meta property="article:published_time" content="2025-03-04T10:00:00Z">',
    );
    const web = pageWeb({
      [A]: { to: "https://www.example.org/b" },
      "https://www.example.org/b": { body },
    });
    const { results, events } = await open([one(A, "soil")], web);
    expect(results.get(A)).toEqual({
      page: {
        url: "https://www.example.org/b",
        title: expect.stringContaining("Soil"),
        mediaType: "text/html",
        openedAt: NOW,
        published: "2025-03-04",
        chars: expect.any(Number),
      },
    });
    expect(events).toEqual([
      expect.objectContaining({
        type: "page_checked",
        topic: "soil",
        finalUrl: "https://www.example.org/b",
        hosts: ["example.org", "www.example.org"],
        result: "readable",
        thin: false,
      }),
    ]);
    expect(JSON.stringify(events)).not.toContain("A sentence");
  });

  it("opens an address once for two topics, and logs events the job log accepts", async () => {
    const web = pageWeb({ [A]: {} });
    const { results, events } = await open([one(A, "soil"), one(A, "water")], web);
    expect(web.asked).toEqual([A]);
    expect(results.size).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0]).not.toHaveProperty("topic");
    const base = { v: 1, seq: 1, at: NOW, jobId: "01ARZ3NDEKTSV4RRFFQ69G5FAV" };
    const parsed = jobLogEventSchema.safeParse({ ...base, ...events[0] });
    expect(parsed.error?.issues ?? []).toEqual([]);
  });

  it("falls back to host and path without a title", async () => {
    const { results } = await open([one(A)], pageWeb({ [A]: { body: html(undefined) } }));
    expect(results.get(A)).toMatchObject({ page: { title: "example.org/a" } });
  });

  it("tries again once after a lost connection, and only once", async () => {
    const lost = new Error("socket hang up");
    const good = pageWeb({ [A]: [lost, {}] });
    expect((await open([one(A)], good)).results.get(A)).toHaveProperty("page");
    expect(good.asked).toHaveLength(2);
    const bad = pageWeb({ [A]: lost });
    const { results, events } = await open([one(A)], bad);
    expect(results.get(A)).toMatchObject({ problem: { code: "failed" } });
    expect(bad.asked).toHaveLength(2);
    expect(events).toHaveLength(1);
    const stopped = pageWeb({ [A]: lost });
    await open([one(A)], stopped, { signal: AbortSignal.abort() });
    expect(stopped.asked).toHaveLength(1);
  });

  it.each([
    ["a 404", {}, "http_status"],
    ["a PDF", { [A]: { type: "application/pdf" } }, "not_text"],
    ["too little text", { [A]: { body: html("Hi", "short") } }, "too_little_text"],
    ["a private address", { [A]: { to: "https://localhost/a" } }, "private_address"],
    ["a redirect to a blocked site", { [A]: { to: "https://x.example.com/a" } }, "avoided_site"],
  ])("refuses %s without another try", async (_name, pages, code) => {
    const web = pageWeb(pages);
    const { results, events } = await open([one(A)], web, { blocked: ["example.com"] });
    expect(results.get(A)).toMatchObject({ problem: { code } });
    expect(web.asked).toEqual([A]);
    expect(events).toEqual([expect.objectContaining({ result: "refused" })]);
  });

  it("opens at most four at a time", async () => {
    let running = 0;
    let most = 0;
    const web = pageWeb({});
    const pages = Array.from({ length: 9 }, (_, n) => one(`https://example.org/${n}`));
    await openPages(
      pages,
      {
        async openPage(url) {
          running += 1;
          most = Math.max(most, running);
          await new Promise((resolve) => setTimeout(resolve, 5));
          running -= 1;
          return web.openPage(url);
        },
      },
      { taskId: "t", clock: () => new Date(NOW), log: () => {} },
    );
    expect(most).toBe(4);
  });
});
