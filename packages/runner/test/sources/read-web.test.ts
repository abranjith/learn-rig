import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readWebSource, type WebReaderOptions } from "../../src/sources/read-web.js";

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
