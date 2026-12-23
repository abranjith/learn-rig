import type { SourcePolicy } from "@learn-rig/contract";
import { describe, expect, it } from "vitest";
import {
  checkStartPages,
  START_PAGES_FILE,
  startPagesFiles,
} from "../../src/sources/check-pages.js";
import { createPublicFetch } from "../../src/sources/public-fetch.js";
import { PRIVATE } from "../helpers/public-web.js";

/** A fake `fetch`: each URL answers from the table; nothing opens a network connection. */
const PROSE =
  "A private network keeps your machines apart from everyone else's. Each one has its own address range, and you decide which parts of it can reach the outside world and which cannot.";

type Answer = { status: number; type?: string; body?: string; location?: string };

function fakeFetch(table: Record<string, Answer>) {
  const asked: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    const answer = table[url];
    if (answer === undefined) {
      return new Response("missing", { status: 404, headers: { "content-type": "text/plain" } });
    }
    const headers: Record<string, string> = { "content-type": answer.type ?? "text/html" };
    if (answer.location !== undefined) {
      headers.location = answer.location;
    }
    return new Response(answer.body ?? "", { status: answer.status, headers });
  }) as typeof fetch;
  return { fn, asked };
}

const policy: SourcePolicy = {
  mcp: [],
  local: [],
  web: { domains: ["docs.example.org"], search: false },
};
const options = (fetch: typeof globalThis.fetch) => ({ userAgent: "learn-rig/test", fetch });

describe("checkStartPages", () => {
  it("a readable page is ok", async () => {
    const { fn } = fakeFetch({
      "https://docs.example.org/start": {
        status: 200,
        body: `<main><p>${PROSE} ${PROSE}</p></main>`,
      },
    });
    const checks = await checkStartPages(["https://docs.example.org/start"], policy, options(fn));
    expect(checks).toEqual([{ url: "https://docs.example.org/start", ok: true }]);
  });

  it("a redirect off the allowed domains is a problem", async () => {
    const { fn, asked } = fakeFetch({
      "https://docs.example.org/moved": {
        status: 302,
        location: "https://elsewhere.example.net/start",
      },
    });
    const [check] = await checkStartPages(["https://docs.example.org/moved"], policy, options(fn));
    expect(check?.ok).toBe(false);
    expect(check?.problem?.code).toBe("not_allowed");
    expect(asked).toEqual(["https://docs.example.org/moved"]);
  });

  it("a PDF is a problem", async () => {
    const { fn } = fakeFetch({
      "https://docs.example.org/guide.pdf": { status: 200, type: "application/pdf", body: "%PDF" },
    });
    const [check] = await checkStartPages(
      ["https://docs.example.org/guide.pdf"],
      policy,
      options(fn),
    );
    expect(check?.problem?.code).toBe("not_text");
  });

  it("a page built by JavaScript is too_little_text", async () => {
    const { fn } = fakeFetch({
      "https://docs.example.org/app": {
        status: 200,
        body: '<html><body><div id="root"></div><script src="/app.js"></script></body></html>',
      },
    });
    const [check] = await checkStartPages(["https://docs.example.org/app"], policy, options(fn));
    expect(check?.problem?.code).toBe("too_little_text");
  });

  it("a host outside the policy is refused without a request", async () => {
    const { fn, asked } = fakeFetch({});
    const [check] = await checkStartPages(["https://other.org/a"], policy, options(fn));
    expect(check?.problem?.code).toBe("not_allowed");
    expect(asked).toEqual([]);
  });

  it("a page on a private network is a problem, not a crash", async () => {
    const fetch = createPublicFetch({ resolve: async () => [PRIVATE] });
    const checks = await checkStartPages(["https://docs.example.org/a"], policy, options(fetch));
    expect(checks).toMatchObject([{ ok: false, problem: { code: "private_address" } }]);
  });

  it("checks every page, in order, and a 404 is a problem", async () => {
    const { fn } = fakeFetch({
      "https://docs.example.org/a": { status: 200, type: "text/plain", body: PROSE.repeat(2) },
    });
    const checks = await checkStartPages(
      ["https://docs.example.org/a", "https://docs.example.org/gone"],
      policy,
      options(fn),
    );
    expect(checks.map((c) => [c.url, c.ok])).toEqual([
      ["https://docs.example.org/a", true],
      ["https://docs.example.org/gone", false],
    ]);
    expect(checks[1]?.problem?.code).toBe("http_status");
  });

  it("no pages, no requests", async () => {
    const { fn, asked } = fakeFetch({});
    expect(await checkStartPages([], policy, options(fn))).toEqual([]);
    expect(asked).toEqual([]);
  });
});

describe("startPagesFiles", () => {
  it("lists the pages under the reading rule", () => {
    const files = startPagesFiles(["https://docs.example.org/a", "https://docs.example.org/b"]);
    const text = files[START_PAGES_FILE] ?? "";
    expect(text).toContain("Start reading here; cite only what you read.");
    expect(text).toContain("- https://docs.example.org/a\n- https://docs.example.org/b\n");
  });

  it("stages nothing without pages", () => {
    expect(startPagesFiles(undefined)).toEqual({});
    expect(startPagesFiles([])).toEqual({});
  });
});
