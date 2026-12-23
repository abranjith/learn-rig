import { expect, it, vi } from "vitest";
import type { JobLogDraft } from "../../src/job/log.js";
import {
  type CheckProposedInput,
  checkProposedPages,
  plainLine,
} from "../../src/research/check-proposed.js";
import { ANY_PUBLIC_HOST, openWebPage } from "../../src/sources/read-web.js";

const AT = "2026-12-23T10:15:00.000Z";
const LONG = "Exhale steadily under water, then turn your head to breathe. ".repeat(40);
const SHORT = "Exhale steadily under water, then turn your head to breathe. ".repeat(6);

const html = (body: string, head = "") =>
  new Response(`<html><head>${head}</head><body><main>${body}</main></body></html>`, {
    headers: { "content-type": "text/html" },
  });
const to = (location: string) => new Response(null, { status: 302, headers: { location } });

const WEB: Record<string, () => Response> = {
  "https://docs.example.com/guide": () =>
    html(
      LONG,
      '<title>The  guide</title><meta property="article:published_time" content="2024-05-01T08:00:00Z">',
    ),
  "https://docs.example.com/plain": () =>
    new Response(LONG, { headers: { "content-type": "text/plain" } }),
  "https://docs.example.com/empty": () => html("Hi."),
  "https://docs.example.com/thin": () => html(SHORT),
  "https://docs.example.com/moved": () => to("https://www.example.org/new#part"),
  "https://www.example.org/new": () => html(LONG),
  "https://docs.example.com/to-avoided": () => to("https://shop.example.net/x"),
  "https://docs.example.com/to-home": () => to("https://www.example.org/"),
  "https://www.example.org/": () => html(LONG),
  "https://www.example.org/?page=2": () => html(LONG),
};

/** Runs the check on addresses the agent opened (unless `opened` says otherwise). */
async function check(
  proposed: (string | Partial<CheckProposedInput["proposed"][number]>)[],
  overrides: Partial<CheckProposedInput> = {},
) {
  const requested: string[] = [];
  const events: JobLogDraft[] = [];
  const pages = proposed.map((page) => ({
    topic: "breathing",
    url: "https://docs.example.com/guide",
    title: "A title",
    why: "It shows each step.",
    ...(typeof page === "string" ? { url: page } : page),
  }));
  const result = await checkProposedPages({
    taskId: "basics",
    attempt: 1,
    proposed: pages,
    opened: pages.map(({ url }) => ({ url })),
    avoid: ["example.net"],
    openPage: (url) =>
      openWebPage(url, {
        domains: ANY_PUBLIC_HOST,
        blocked: ["example.net"],
        userAgent: "learn-rig/test",
        fetch: async (input) => {
          requested.push(String(input));
          return WEB[String(input)]?.() ?? new Response(null, { status: 404 });
        },
      }),
    clock: () => new Date(AT),
    log: (event) => events.push(event),
    ...overrides,
  });
  return { ...result, requested, events };
}

it("keeps a readable page with what learn-rig read, not what the agent claims", async () => {
  const { readable, refused, events } = await check(["https://docs.example.com/guide#step-2"]);
  expect(refused).toEqual([]);
  expect(readable).toEqual([
    {
      topic: "breathing",
      url: "https://docs.example.com/guide#step-2",
      thin: false,
      source: {
        via: { type: "web", tool: "web", url: "https://docs.example.com/guide" },
        title: "A title",
        mediaType: "text/html",
        why: "It shows each step.",
        openedAt: AT,
        published: "2024-05-01",
        chars: LONG.trim().length,
      },
    },
  ]);
  expect(events).toEqual([
    {
      type: "page_checked",
      taskId: "basics",
      attempt: 1,
      topic: "breathing",
      via: { type: "web", tool: "web", url: "https://docs.example.com/guide#step-2" },
      finalUrl: "https://docs.example.com/guide",
      hosts: ["docs.example.com"],
      result: "readable",
      thin: false,
      chars: LONG.trim().length,
    },
  ]);
});

it.each([
  ["an invented link", "https://docs.example.com/nope", "http_status", ["docs.example.com"]],
  ["too little text", "https://docs.example.com/empty", "too_little_text", ["docs.example.com"]],
  [
    "a redirect to a home page",
    "https://docs.example.com/to-home",
    "home_page",
    ["docs.example.com", "www.example.org"],
  ],
  ["a home page itself", "https://www.example.org/", "home_page", ["www.example.org"]],
  [
    "a redirect to an avoided site",
    "https://docs.example.com/to-avoided",
    "avoided_site",
    ["docs.example.com", "shop.example.net"],
  ],
])("refuses %s", async (_name, url, code, hosts) => {
  const { readable, refused, events, requested } = await check([url]);
  expect(readable).toEqual([]);
  expect(refused).toMatchObject([{ topic: "breathing", url, problem: { code } }]);
  expect(events).toMatchObject([{ result: "refused", hosts, problem: { code } }]);
  expect(requested.join()).not.toContain("example.net");
});

it.each([
  ["http", "http://docs.example.com/guide", "not_allowed"],
  ["credentials", "https://me:pw@docs.example.com/guide", "not_allowed"],
  ["a search page", "https://docs.example.com/search?q=breathing", "not_allowed"],
  ["an avoided site", "https://example.net/a", "avoided_site"],
  ["a subdomain of an avoided site", "https://shop.example.net/a", "avoided_site"],
])("refuses %s without contacting it", async (_name, url, code) => {
  const { refused, events, requested } = await check([url]);
  expect(refused[0]?.problem.code).toBe(code);
  expect(events).toHaveLength(1);
  expect(requested).toEqual([]);
});

it("refuses what isn't an address; there is no host to log", async () => {
  const { refused, events } = await check(["the guide"]);
  expect(refused[0]?.problem.code).toBe("not_allowed");
  expect(events).toEqual([]);
});

it("refuses a page the agent never opened, before opening it", async () => {
  const { refused, requested } = await check(["https://docs.example.com/guide"], { opened: [] });
  expect(refused[0]?.problem.code).toBe("not_opened");
  expect(requested).toEqual([]);
});

it("the final address of an opened page counts as opened", async () => {
  const opened = [
    { url: "https://docs.example.com/moved#x", finalUrl: "https://www.example.org/new" },
  ];
  const { readable } = await check(["https://www.example.org/new"], { opened });
  expect(readable).toHaveLength(1);
});

it("stores the final address after a redirect to another host", async () => {
  const { readable, events } = await check(["https://docs.example.com/moved"]);
  expect(readable[0]?.source.via).toMatchObject({ url: "https://www.example.org/new" });
  expect(events).toMatchObject([{ hosts: ["docs.example.com", "www.example.org"] }]);
});

it("keeps a thin page and says so; a site's root with a query is a page", async () => {
  const { readable, events } = await check([
    "https://docs.example.com/thin",
    "https://www.example.org/?page=2",
  ]);
  expect(readable.map(({ thin }) => thin)).toEqual([true, false]);
  expect(events).toMatchObject([{ thin: true }, { thin: false }]);
});

it("two addresses that end at one page are one source of a topic, but not of two topics", async () => {
  const moved = { url: "https://docs.example.com/moved" };
  const direct = { url: "https://www.example.org/new" };
  const one = await check([moved, direct]);
  expect(one.readable).toHaveLength(1);
  expect(one.events).toHaveLength(2);
  const two = await check([moved, { ...direct, topic: "turning" }]);
  expect(two.readable.map(({ topic }) => topic)).toEqual(["breathing", "turning"]);
});

it("opens an address once, however often it is proposed, and at most four at a time", async () => {
  let open = 0;
  let most = 0;
  const openPage = vi.fn(async (url: string) => {
    open += 1;
    most = Math.max(most, open);
    await new Promise((resolve) => setTimeout(resolve, 5));
    open -= 1;
    return { text: LONG, finalUrl: url, mediaType: "text/plain", hops: [] };
  });
  const urls = Array.from({ length: 9 }, (_, n) => `https://docs.example.com/${n}`);
  const { readable } = await check(
    [...urls, { url: "https://docs.example.com/0", topic: "turning" }],
    { openPage },
  );
  expect(readable).toHaveLength(10);
  expect(openPage).toHaveBeenCalledTimes(9);
  expect(most).toBe(4);
});

it("cleans the agent's text, and uses the page's title when it gives none", async () => {
  const { readable } = await check([
    { title: `<b>Big</b>\n\u202Etitle\u0007 ${"x".repeat(5000)}`, why: "a\nb\t`c`" },
    { url: "https://docs.example.com/guide", title: "", topic: "turning" },
    { url: "https://docs.example.com/plain", title: " \n", why: "<p>" },
  ]);
  expect(readable[0]?.source.title).toMatch(/^Big title x+…$/);
  expect(readable[0]?.source.title).toHaveLength(200);
  expect(readable[0]?.source.why).toBe("a b c");
  expect(readable[1]?.source.title).toBe("The guide");
  // A plain-text page has no title of its own.
  expect(readable[2]?.source).toMatchObject({
    title: "docs.example.com/plain",
    why: "docs.example.com/plain",
  });
  expect(readable[2]?.source).not.toHaveProperty("published");
});

it("plainLine never cuts a character in half", () => {
  expect(plainLine("ab😀cd", 4)).toBe("ab…");
  expect(plainLine("[Guide](https://x.example) _to_ it", 50)).toBe("Guide _to_ it");
});
