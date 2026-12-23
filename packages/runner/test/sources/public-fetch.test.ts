import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { Agent } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import {
  brotliCompressSync,
  deflateRawSync,
  deflateSync,
  gzipSync,
  zstdCompressSync,
} from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPublicFetch,
  HostCheckError,
  type PublicFetchOptions,
} from "../../src/sources/public-fetch.js";
import { readWebSource } from "../../src/sources/read-web.js";
import { localRequest, PRIVATE, PUBLIC, PUBLIC_V6 } from "../helpers/public-web.js";

const TEXT = "Exhale steadily under water, then turn your head to breathe. ".repeat(20);
const ENCODED: Record<string, { encoding: string; body: Buffer }> = {
  "/gzip": { encoding: "gzip", body: gzipSync(TEXT) },
  "/x-gzip": { encoding: "X-GZIP", body: gzipSync(TEXT) },
  "/deflate": { encoding: "deflate", body: deflateSync(TEXT) },
  "/deflate-raw": { encoding: "deflate", body: deflateRawSync(TEXT) },
  "/br": { encoding: "br", body: brotliCompressSync(TEXT) },
  "/zstd": { encoding: "zstd", body: zstdCompressSync(TEXT) },
  "/identity": { encoding: "identity", body: Buffer.from(TEXT) },
  "/gzip-then-br": { encoding: "gzip, br", body: brotliCompressSync(gzipSync(TEXT)) },
  "/deflate-then-gzip": { encoding: "deflate, gzip", body: gzipSync(deflateSync(TEXT)) },
  "/unknown": { encoding: "compress", body: Buffer.from(TEXT) },
  "/not-gzip": { encoding: "gzip", body: Buffer.from(TEXT) },
  "/deflate-empty": { encoding: "deflate", body: Buffer.alloc(0) },
};

let server: Server;
const port = () => (server.address() as AddressInfo).port;
const seen: { path: string; headers: IncomingHttpHeaders }[] = [];
let lastSocket: Socket | undefined;

beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url ?? "/";
    seen.push({ path, headers: req.headers });
    lastSocket = req.socket;
    const encoded = ENCODED[path];
    if (encoded !== undefined) {
      res.writeHead(200, { "content-type": "text/plain", "content-encoding": encoded.encoding });
      // Two writes, so a decoder sees its input in pieces.
      res.write(encoded.body.subarray(0, 5));
      res.end(encoded.body.subarray(5));
      return;
    }
    switch (path) {
      case "/plain":
        res.writeHead(200, { "content-type": "text/plain" });
        res.end(TEXT);
        return;
      case "/redirect":
        res.writeHead(302, { location: "https://docs.example.com/plain" });
        res.end();
        return;
      case "/no-content":
        res.writeHead(204);
        res.end();
        return;
      case "/cut":
      case "/cut-gzip": {
        const body = path === "/cut" ? Buffer.from(TEXT) : gzipSync(TEXT);
        res.writeHead(200, {
          "content-type": "text/plain",
          "content-length": body.length,
          ...(path === "/cut" ? {} : { "content-encoding": "gzip" }),
        });
        res.write(body.subarray(0, 20), () => setTimeout(() => req.socket.destroy(), 20));
        return;
      }
      case "/no-headers":
        return; // never answers
      case "/endless":
      case "/endless-gzip":
        res.writeHead(200, {
          "content-type": "text/plain",
          ...(path === "/endless" ? {} : { "content-encoding": "gzip" }),
        });
        res.write(path === "/endless" ? "start" : gzipSync(TEXT).subarray(0, 30));
        return; // never ends
      default:
        res.writeHead(404);
        res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});
beforeEach(() => {
  seen.length = 0;
  lastSocket = undefined;
});

function setup(resolve: PublicFetchOptions["resolve"] = async () => [PUBLIC]) {
  const local = localRequest(port);
  const lookup = vi.fn(resolve);
  return {
    sent: local.sent,
    resolve: lookup,
    fetch: createPublicFetch({ resolve: lookup, request: local.request }),
  };
}

const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (cause: unknown) => cause as HostCheckError,
  );

describe("the checked address is the one used", () => {
  it("pins every checked address, in both callback forms", async () => {
    const { fetch, sent, resolve } = setup(async () => [PUBLIC, PUBLIC_V6]);
    expect(await (await fetch("https://docs.example.com/plain")).text()).toBe(TEXT);
    expect(resolve).toHaveBeenCalledExactlyOnceWith("docs.example.com");
    expect(sent[0]?.all).toEqual([PUBLIC, PUBLIC_V6]);
    expect(sent[0]?.single).toEqual(PUBLIC);
  });

  it("uses a new agent for each request, never the global one", async () => {
    const { fetch, sent } = setup();
    await (await fetch("https://docs.example.com/plain")).text();
    await (await fetch("https://docs.example.com/plain")).text();
    const agents = sent.map(({ options }) => options.agent as Agent);
    expect(agents[0]).toBeInstanceOf(Agent);
    expect(agents[0]).not.toBe(agents[1]);
    expect(agents[0]?.options.keepAlive).toBe(false);
  });

  it.each([
    ["one private address", [PRIVATE]],
    ["one public and one private address", [PUBLIC, PRIVATE]],
    ["an IPv4 address written as IPv6", [{ address: "::ffff:127.0.0.1", family: 6 }]],
  ])("refuses a name with %s, without a request", async (_name, answer) => {
    const { fetch, sent } = setup(async () => answer);
    const cause = await refusal(fetch("https://docs.example.com/plain"));
    expect(cause).toBeInstanceOf(HostCheckError);
    expect(cause?.code).toBe("private_address");
    expect(cause?.message).toContain("docs.example.com isn't on the public web");
    expect(cause?.message).not.toContain(answer.at(-1)?.address);
    expect(sent).toEqual([]);
  });

  it("checks an address written in the link itself, without a lookup", async () => {
    const { fetch, sent, resolve } = setup();
    for (const host of ["127.0.0.1", "2130706433", "[::1]", "[::ffff:127.0.0.1]"]) {
      expect((await refusal(fetch(`https://${host}/`)))?.code, host).toBe("private_address");
    }
    expect(sent).toEqual([]);
    expect((await fetch("https://8.8.8.8/plain")).status).toBe(200);
    expect((await fetch("https://[2606:4700:4700::1111]/plain")).status).toBe(200);
    expect(sent.map(({ single }) => single)).toEqual([
      { address: "8.8.8.8", family: 4 },
      PUBLIC_V6,
    ]);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("a host that answers differently the second time can't move the connection", async () => {
    const answers = [[PUBLIC], [PRIVATE]];
    const { fetch, sent, resolve } = setup(async () => answers.shift() ?? [PRIVATE]);
    const read = await readWebSource("https://docs.example.com/redirect", {
      domains: ["docs.example.com"],
      userAgent: "learn-rig/test",
      fetch,
    });
    // The first request used the public answer; the redirect was looked up and checked again.
    expect(read).toMatchObject({ problem: { code: "private_address" } });
    expect(sent.map(({ all }) => all)).toEqual([[PUBLIC]]);
    expect(seen.map(({ path }) => path)).toEqual(["/redirect"]);
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it("reports a name that isn't found or has no address", async () => {
    const missing = setup(() =>
      Promise.reject(Object.assign(new Error("getaddrinfo"), { code: "ENOTFOUND" })),
    );
    const cause = await refusal(missing.fetch("https://gone.example.com/"));
    expect(cause).toMatchObject({ name: "HostCheckError", code: "failed" });
    expect(cause?.message).toContain("ENOTFOUND");
    const empty = setup(async () => []);
    expect((await refusal(empty.fetch("https://gone.example.com/")))?.code).toBe("failed");
  });

  it("takes only https GET requests", async () => {
    const { fetch, sent } = setup();
    await expect(fetch("http://docs.example.com/plain")).rejects.toThrow(TypeError);
    await expect(fetch("https://docs.example.com/plain", { method: "POST" })).rejects.toThrow(
      TypeError,
    );
    expect(sent).toEqual([]);
  });
});

describe("requests and responses", () => {
  it("sends the caller's headers and the ones Node's fetch sends", async () => {
    const { fetch } = setup();
    await fetch(new URL("https://docs.example.com/plain"), {
      headers: { "User-Agent": "learn-rig/1.2.3", accept: "text/html" },
    });
    expect(seen[0]?.headers).toMatchObject({
      "user-agent": "learn-rig/1.2.3",
      accept: "text/html",
      "accept-language": "*",
      "sec-fetch-mode": "cors",
      "accept-encoding": "br, gzip, deflate, zstd",
    });
    expect(seen[0]?.headers.cookie).toBeUndefined();
  });

  it("returns a redirect instead of following it, and a null body for 204", async () => {
    const { fetch } = setup();
    const redirect = await fetch("https://docs.example.com/redirect");
    expect([redirect.status, redirect.headers.get("location")]).toEqual([
      302,
      "https://docs.example.com/plain",
    ]);
    const empty = await fetch("https://docs.example.com/no-content");
    expect([empty.status, empty.body]).toEqual([204, null]);
  });

  it.each([
    "/gzip",
    "/x-gzip",
    "/deflate",
    "/deflate-raw",
    "/br",
    "/zstd",
    "/identity",
    "/gzip-then-br",
    "/deflate-then-gzip",
  ])("unpacks %s", async (path) => {
    const { fetch } = setup();
    expect(await (await fetch(`https://docs.example.com${path}`)).text()).toBe(TEXT);
  });

  it("an empty deflate body is empty text", async () => {
    const { fetch } = setup();
    expect(await (await fetch("https://docs.example.com/deflate-empty")).text()).toBe("");
  });

  it("fails on an unknown encoding and on data that isn't what it says", async () => {
    const { fetch } = setup();
    await expect(fetch("https://docs.example.com/unknown")).rejects.toThrow(/unknown content enc/);
    const bad = await fetch("https://docs.example.com/not-gzip");
    await expect(bad.text()).rejects.toThrow();
  });

  it.each(["/cut", "/cut-gzip"])("a body cut off in the middle fails: %s", async (path) => {
    const { fetch } = setup();
    const response = await fetch(`https://docs.example.com${path}`);
    await expect(response.text()).rejects.toThrow();
  });
});

describe("stopping", () => {
  it("stops during the name lookup, without a request", async () => {
    const { fetch, sent } = setup(() => new Promise(() => {}));
    const controller = new AbortController();
    const pending = refusal(fetch("https://docs.example.com/plain", { signal: controller.signal }));
    controller.abort();
    expect((await pending)?.code).toBe("failed");
    expect(
      (await refusal(fetch("https://docs.example.com/", { signal: controller.signal })))?.code,
    ).toBe("failed");
    expect(sent).toEqual([]);
  });

  it("stops while waiting for the headers", async () => {
    const { fetch } = setup();
    const controller = new AbortController();
    const pending = fetch("https://docs.example.com/no-headers", { signal: controller.signal });
    await vi.waitFor(() => expect(lastSocket).toBeDefined());
    controller.abort();
    await expect(pending).rejects.toThrow();
    await vi.waitFor(() => expect(lastSocket?.destroyed).toBe(true));
  });

  it.each(["/endless", "/endless-gzip"])("stops during the body: %s", async (path) => {
    const { fetch } = setup();
    const controller = new AbortController();
    const response = await fetch(`https://docs.example.com${path}`, { signal: controller.signal });
    const body = response.text();
    controller.abort();
    await expect(body).rejects.toThrow();
    await vi.waitFor(() => expect(lastSocket?.destroyed).toBe(true));
  });

  it.each(["/endless", "/endless-gzip"])("cancelling closes the socket: %s", async (path) => {
    const { fetch } = setup();
    const response = await fetch(`https://docs.example.com${path}`);
    await response.body?.cancel();
    await vi.waitFor(() => expect(lastSocket?.destroyed).toBe(true));
  });
});
