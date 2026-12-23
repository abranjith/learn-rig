import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPublicFetch, type ResolvedAddress } from "../../src/sources/public-fetch.js";
import {
  ANY_PUBLIC_HOST,
  openWebPage,
  readWebSource,
  type WebReaderOptions,
} from "../../src/sources/read-web.js";
import { localRequest, PRIVATE, PUBLIC } from "../helpers/public-web.js";

/**
 * A local server stands in for the web: the injected `fetch` sends every request for an
 * allowed-looking host to 127.0.0.1. Nothing here opens a real network connection.
 */
/** Enough prose for a page to count as readable (at least 200 characters). */
const PROSE =
  "A private network keeps your machines apart from everyone else's. Each one has its own address range, and you decide which parts of it can reach the outside world and which cannot.";
const LONG = `${PROSE} ${PROSE}`;

let server: Server;
let port = 0;
const seen: { host: string; path: string; headers: IncomingHttpHeaders }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url ?? "/";
    seen.push({ host: String(req.headers["x-test-host"]), path, headers: req.headers });
    const send = (
      status: number,
      type: string,
      body: string,
      headers: Record<string, string> = {},
    ) => {
      res.writeHead(status, { "content-type": type, ...headers });
      res.end(body);
    };
    switch (path) {
      case "/page":
        return send(
          200,
          "text/html; charset=utf-8",
          `<nav>menu</nav><main><p>Hello  VPC</p><p>${LONG}</p></main>`,
        );
      case "/spa":
        return send(
          200,
          "text/html",
          '<html><head><title>App</title><script src="/app.js"></script></head><body><div id="root"></div><script>start()</script></body></html>',
        );
      case "/nav-heavy":
        return send(
          200,
          "text/html",
          `<body><nav>${LONG}</nav><main><p>Short.</p></main><footer>${LONG}</footer></body>`,
        );
      case "/chars-199":
        return send(200, "text/plain", "a".repeat(199));
      case "/chars-200":
        return send(200, "text/plain", "a".repeat(200));
      case "/plain":
        return send(200, "text/plain", `plain text ${LONG}`);
      case "/md":
        return send(200, "text/markdown; charset=utf-8", `# Title\n\n${LONG}`);
      case "/to-page":
        return send(302, "text/plain", "", { location: "/page" });
      case "/to-sub":
        return send(301, "text/plain", "", { location: "https://cdn.docs.example.com/page" });
      case "/to-evil":
        return send(302, "text/plain", "", { location: "https://evil.example.net/page" });
      case "/to-http":
        return send(302, "text/plain", "", { location: "http://docs.example.com/page" });
      case "/no-location":
        return send(302, "text/plain", "");
      case "/to-private":
        return send(302, "text/plain", "", { location: "https://intranet.example.net/page" });
      case "/to-localhost":
        return send(302, "text/plain", "", { location: "https://localhost/page" });
      case "/to-missing":
        return send(302, "text/plain", "", { location: "https://other.example.net/missing#top" });
      case "/odd-type":
        return send(200, "Text/HTML; Charset=UTF-8", `<main><p>${LONG}</p></main>`);
      case "/bomb": {
        const packed = gzipSync("z".repeat(200_000));
        res.writeHead(200, {
          "content-type": "text/plain",
          "content-encoding": "gzip",
          "content-length": packed.length,
        });
        return res.end(packed);
      }
      case "/loop":
        return send(302, "text/plain", "", { location: "/loop" });
      case "/pdf":
        return send(200, "application/pdf", "%PDF");
      case "/untyped":
        res.writeHead(200);
        return res.end("x");
      case "/big":
        return send(200, "text/plain", "x".repeat(2000));
      case "/big-chunked": {
        res.writeHead(200, { "content-type": "text/plain" });
        for (let i = 0; i < 20; i += 1) {
          res.write("y".repeat(100));
        }
        return res.end();
      }
      case "/slow":
        res.writeHead(200, { "content-type": "text/plain" });
        res.write("partial");
        return; // never ends
      default:
        return send(404, "text/plain", "missing");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const calls: string[] = [];
const localFetch: typeof fetch = (input, init) => {
  const url = new URL(String(input));
  calls.push(url.href);
  if (url.protocol !== "https:") {
    throw new Error("test fetch only takes https");
  }
  const headers = new Headers(init?.headers);
  headers.set("x-test-host", url.hostname);
  return fetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, { ...init, headers });
};

const options = (extra: Partial<WebReaderOptions> = {}): WebReaderOptions => ({
  domains: ["docs.example.com"],
  userAgent: "learn-rig/1.2.3",
  fetch: localFetch,
  ...extra,
});

async function problem(url: string, extra: Partial<WebReaderOptions> = {}) {
  const result = await readWebSource(url, options(extra));
  return "problem" in result ? result.problem.code : `text: ${result.text}`;
}

describe("readWebSource", () => {
  it("reads an HTML page as its readable text", async () => {
    const result = await readWebSource("https://docs.example.com/page#frag", options());
    expect(result).toEqual({ text: `Hello VPC\n\n${LONG}` });
  });

  it("reads plain text and Markdown as they are", async () => {
    expect(await readWebSource("https://docs.example.com/plain", options())).toEqual({
      text: `plain text ${LONG}`,
    });
    expect(await readWebSource("https://docs.example.com/md", options())).toEqual({
      text: `# Title\n\n${LONG}`,
    });
  });

  it("sends only the learn-rig user agent: no cookies, no credentials", async () => {
    seen.length = 0;
    await readWebSource("https://docs.example.com/plain", options());
    const headers = seen[0]?.headers ?? {};
    expect(headers["user-agent"]).toBe("learn-rig/1.2.3");
    expect(headers.cookie).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
  });

  it("follows a redirect on the same domain or a subdomain", async () => {
    expect(await problem("https://docs.example.com/to-page")).toMatch(/^text: Hello VPC/);
    expect(await problem("https://docs.example.com/to-sub")).toMatch(/^text: Hello VPC/);
  });

  it("refuses a page built by JavaScript: too little text", async () => {
    const result = await readWebSource("https://docs.example.com/spa", options());
    expect(result).toMatchObject({ problem: { code: "too_little_text" } });
    if ("problem" in result) {
      expect(result.problem.message).toContain("almost no readable text");
      expect(result.problem.message).toContain("rig sources add");
    }
  });

  it("199 normalized characters are refused, 200 accepted", async () => {
    expect(await problem("https://docs.example.com/chars-199")).toBe("too_little_text");
    expect(await problem("https://docs.example.com/chars-200")).toBe(`text: ${"a".repeat(200)}`);
  });

  it("navigation and footers do not count toward the minimum", async () => {
    expect(await problem("https://docs.example.com/nav-heavy")).toBe("too_little_text");
  });

  it("refuses a redirect to an unlisted domain without fetching it", async () => {
    calls.length = 0;
    expect(await problem("https://docs.example.com/to-evil")).toBe("not_allowed");
    expect(calls).toEqual(["https://docs.example.com/to-evil"]);
  });

  it("refuses a redirect to http", async () => {
    expect(await problem("https://docs.example.com/to-http")).toBe("not_allowed");
  });

  it("refuses an unlisted domain, http and credentials up front", async () => {
    calls.length = 0;
    expect(await problem("https://evil.example.net/page")).toBe("not_allowed");
    expect(await problem("http://docs.example.com/page")).toBe("not_allowed");
    expect(await problem("https://u:p@docs.example.com/page")).toBe("not_allowed");
    expect(await problem("nonsense")).toBe("not_allowed");
    expect(calls).toEqual([]);
  });

  it("stops after five redirects", async () => {
    calls.length = 0;
    expect(await problem("https://docs.example.com/loop")).toBe("redirect");
    expect(calls).toHaveLength(6);
  });

  it("refuses a redirect without a location", async () => {
    expect(await problem("https://docs.example.com/no-location")).toBe("redirect");
  });

  it("refuses content that is not text", async () => {
    expect(await problem("https://docs.example.com/pdf")).toBe("not_text");
    expect(await problem("https://docs.example.com/untyped")).toBe("not_text");
  });

  it("reports an error status", async () => {
    expect(await problem("https://docs.example.com/missing")).toBe("http_status");
  });

  it("enforces the size cap from the header and from the stream", async () => {
    expect(await problem("https://docs.example.com/big", { maxBytes: 1000 })).toBe("too_large");
    expect(await problem("https://docs.example.com/big-chunked", { maxBytes: 1000 })).toBe(
      "too_large",
    );
    expect(await problem("https://docs.example.com/big-chunked", { maxBytes: 5000 })).toMatch(
      /^text: y+$/,
    );
  });

  it("times out", async () => {
    expect(await problem("https://docs.example.com/slow", { timeoutMs: 200 })).toBe("timeout");
  });

  it("stops when the caller aborts", async () => {
    const controller = new AbortController();
    const pending = problem("https://docs.example.com/slow", { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    expect(await pending).toBe("failed");
  });

  it("reports a network failure", async () => {
    const failing: typeof fetch = () => Promise.reject(new Error("ECONNREFUSED"));
    expect(await problem("https://docs.example.com/page", { fetch: failing })).toBe("failed");
  });
});

/** The real transport over the local server, with made-up DNS answers. */
function checkedFetch(names: Record<string, readonly ResolvedAddress[]> = {}) {
  const local = localRequest(() => port);
  const fetch = createPublicFetch({
    request: local.request,
    resolve: async (host) => {
      const answer = names[host];
      if (answer === undefined) {
        throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
      }
      return answer;
    },
  });
  return { fetch, sent: local.sent };
}

describe("only the public web", () => {
  const NAMES = { "docs.example.com": [PUBLIC], "intranet.example.net": [PRIVATE] };

  it("refuses a redirect from a public to a private address, without a second request", async () => {
    const { fetch, sent } = checkedFetch(NAMES);
    expect(
      await problem("https://docs.example.com/to-private", {
        domains: ["docs.example.com", "example.net"],
        fetch,
      }),
    ).toBe("private_address");
    expect(sent).toHaveLength(1);
  });

  it.each([
    "https://127.0.0.1/",
    "https://2130706433/",
    "https://0x7f.1/",
    "https://127.1/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://localhost/",
    "https://printer.local/",
  ])("refuses %s, written directly in a link", async (url) => {
    calls.length = 0;
    // Allowed by the domain list, so only the address check can refuse it.
    const domains = [new URL(url).hostname];
    const read = await readWebSource(url, options({ domains }));
    expect(read).toMatchObject({ problem: { code: "private_address" } });
    expect(await problem(url, { domains: ANY_PUBLIC_HOST })).toBe("private_address");
    expect(calls).toEqual([]);
  });

  it("the message says what to look for and never names the address found", async () => {
    const { fetch } = checkedFetch(NAMES);
    const read = await readWebSource("https://intranet.example.net/page", {
      domains: ANY_PUBLIC_HOST,
      userAgent: "learn-rig/test",
      fetch,
    });
    const message = "problem" in read ? read.problem.message : "";
    expect(message).toContain("intranet.example.net isn't on the public web");
    expect(message).toMatch(/VPN/);
    expect(message).not.toContain(PRIVATE.address);
  });

  it("a small compressed page that unpacks to more than the cap is too large", async () => {
    const { fetch } = checkedFetch(NAMES);
    expect(await problem("https://docs.example.com/bomb", { fetch, maxBytes: 50_000 })).toBe(
      "too_large",
    );
    expect(await problem("https://docs.example.com/bomb", { fetch })).toMatch(/^text: z+$/);
  });

  it("a name that isn't found is a failure", async () => {
    const { fetch } = checkedFetch({});
    expect(await problem("https://docs.example.com/page", { fetch })).toBe("failed");
  });

  it("names the code when an error has no message", async () => {
    const failing: typeof fetch = () =>
      Promise.reject(Object.assign(new AggregateError([]), { code: "ECONNREFUSED" }));
    const read = await readWebSource("https://docs.example.com/page", options({ fetch: failing }));
    expect("problem" in read && read.problem.message).toContain("ECONNREFUSED");
  });
});

describe("openWebPage", () => {
  const open = (url: string, extra: Partial<WebReaderOptions> = {}) =>
    openWebPage(url, options({ domains: ANY_PUBLIC_HOST, ...extra }));

  it("follows a redirect to another host and reports where it ended", async () => {
    expect(await open("https://docs.example.com/to-evil#part")).toEqual({
      text: `Hello VPC\n\n${LONG}`,
      finalUrl: "https://evil.example.net/page",
      mediaType: "text/html",
      hops: [
        { host: "docs.example.com", contacted: true },
        { host: "evil.example.net", contacted: true },
      ],
    });
  });

  it("a refused last host was not contacted; one that answered with an error was", async () => {
    expect(await open("https://docs.example.com/to-localhost")).toMatchObject({
      problem: { code: "private_address" },
      hops: [
        { host: "docs.example.com", contacted: true },
        { host: "localhost", contacted: false },
      ],
    });
    expect(await open("https://docs.example.com/to-missing")).toMatchObject({
      problem: { code: "http_status" },
      hops: [
        { host: "docs.example.com", contacted: true },
        { host: "other.example.net", contacted: true },
      ],
    });
  });

  it("a host refused by its address, not found, or never looked up was not contacted", async () => {
    const { fetch } = checkedFetch({ "intranet.example.net": [PRIVATE] });
    for (const [url, code] of [
      ["https://intranet.example.net/page", "private_address"],
      ["https://gone.example.net/page", "failed"],
    ] as const) {
      expect(await open(url, { fetch })).toEqual({
        problem: { code, message: expect.any(String) },
        hops: [{ host: new URL(url).hostname, contacted: false }],
      });
    }
    const slow = createPublicFetch({ resolve: () => new Promise(() => {}) });
    expect(await open("https://slow.example.net/", { fetch: slow, timeoutMs: 50 })).toMatchObject({
      problem: { code: "timeout" },
      hops: [{ host: "slow.example.net", contacted: false }],
    });
  });

  it("still refuses http, credentials and local names", async () => {
    calls.length = 0;
    for (const [url, code] of [
      ["http://docs.example.com/page", "not_allowed"],
      ["https://u:p@docs.example.com/page", "not_allowed"],
      ["https://printer.local/", "private_address"],
      ["file:///etc/hosts", "not_allowed"],
      ["nonsense", "not_allowed"],
    ] as const) {
      expect(await open(url), url).toMatchObject({ problem: { code } });
    }
    expect((await open("nonsense")).hops).toEqual([]);
    expect(await open("https://docs.example.com/to-http")).toMatchObject({
      problem: { code: "not_allowed" },
    });
    expect(calls).toEqual(["https://docs.example.com/to-http"]);
  });

  it("six redirects are too many, with six hops", async () => {
    const read = await open("https://docs.example.com/loop");
    expect(read).toMatchObject({ problem: { code: "redirect" } });
    expect(read.hops).toHaveLength(6);
  });

  it("the media type is lower case, without parameters", async () => {
    expect(await open("https://docs.example.com/odd-type")).toMatchObject({
      mediaType: "text/html",
    });
    expect(await open("https://docs.example.com/md")).toMatchObject({ mediaType: "text/markdown" });
  });

  it("a list of domains is enforced as before, and an empty list allows nothing", async () => {
    calls.length = 0;
    expect(
      await open("https://docs.example.com/to-evil", { domains: ["docs.example.com"] }),
    ).toMatchObject({
      problem: { code: "not_allowed" },
      hops: [{ contacted: true }, { host: "evil.example.net", contacted: false }],
    });
    calls.length = 0;
    expect(await open("https://docs.example.com/page", { domains: [] })).toMatchObject({
      problem: { code: "not_allowed" },
    });
    expect(calls).toEqual([]);
  });

  it("a blocked site is refused before it is contacted, also after a redirect", async () => {
    calls.length = 0;
    for (const url of ["https://evil.example.net/a", "https://docs.example.com/to-evil"]) {
      const read = await open(url, { blocked: ["example.net"] });
      expect(read).toMatchObject({ problem: { code: "avoided_site" } });
      expect(read.hops.at(-1)).toEqual({ host: "evil.example.net", contacted: false });
    }
    expect(calls).toEqual(["https://docs.example.com/to-evil"]);
  });
});
