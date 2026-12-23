import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  brotliCompressSync,
  deflateRawSync,
  deflateSync,
  gzipSync,
  zstdCompressSync,
} from "node:zlib";
import { afterAll, beforeAll, expect, it } from "vitest";
import { hashSourceText } from "../../src/sources/normalize.js";
import { createPublicFetch } from "../../src/sources/public-fetch.js";
import { readWebSource } from "../../src/sources/read-web.js";
import { localRequest, PUBLIC } from "../helpers/public-web.js";

/**
 * `rig refresh` compares fingerprints, so the address-checked transport must read a page exactly
 * as Node's `fetch` did (TASK-003). Both read the same local server here.
 */
const WORDS = "El niño respiró: ¿qué tal? Größe, café, naïve – “quoted” … ".repeat(12);
const LATIN = "El niño respiró: ¿qué tal? Größe, café, naïve. ".repeat(12);
const html = (text: string) =>
  `<html><body><nav>menu</nav><main><p>${text}</p></main></body></html>`;

/** windows-1252: Latin-1 plus the curly quotes and dashes in 0x80–0x9f. */
const CP1252: Record<string, number> = { "–": 0x96, "“": 0x93, "”": 0x94, "…": 0x85 };
const cp1252 = (text: string) =>
  Buffer.from([...text].map((char) => CP1252[char] ?? char.charCodeAt(0)));

interface Page {
  readonly type: string;
  readonly body: Buffer;
  readonly encoding?: string;
  /** Write this many bytes at a time. */
  readonly pieces?: number;
}
const UTF8 = Buffer.from(html(WORDS));
const PAGES: Record<string, Page> = {
  "/plain": { type: "text/html; charset=utf-8", body: UTF8 },
  "/gzip": { type: "text/html; charset=utf-8", body: gzipSync(UTF8), encoding: "gzip" },
  "/deflate": { type: "text/html", body: deflateSync(UTF8), encoding: "deflate" },
  "/deflate-raw": { type: "text/html", body: deflateRawSync(UTF8), encoding: "deflate" },
  "/br": { type: "text/html", body: brotliCompressSync(UTF8), encoding: "br" },
  "/zstd": { type: "text/html", body: zstdCompressSync(UTF8), encoding: "zstd" },
  "/latin1": {
    type: "text/html; charset=ISO-8859-1",
    body: Buffer.from(html(LATIN), "latin1"),
  },
  "/cp1252": { type: 'text/html; charset="windows-1252"', body: cp1252(html(WORDS)) },
  "/unknown-charset": { type: "text/html; charset=x-none", body: UTF8 },
  "/bom": { type: "text/plain", body: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), UTF8]) },
  "/chunked": { type: "text/markdown", body: Buffer.from(`# Título\r\n\r\n${WORDS}`), pieces: 64 },
  // Three bytes at a time cuts through two- and three-byte characters.
  "/split": { type: "text/plain", body: Buffer.from(WORDS.slice(0, 260)), pieces: 3 },
};

let server: Server;
const port = () => (server.address() as AddressInfo).port;
beforeAll(async () => {
  server = createServer(async (req, res) => {
    const page = PAGES[req.url ?? ""];
    if (page === undefined) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "content-type": page.type,
      ...(page.encoding === undefined ? {} : { "content-encoding": page.encoding }),
    });
    const size = page.pieces ?? page.body.length;
    for (let at = 0; at < page.body.length; at += size) {
      await new Promise((resolve) => res.write(page.body.subarray(at, at + size), resolve));
    }
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

it.each(Object.keys(PAGES))("reads %s as Node's fetch does", async (path) => {
  const read = async (fetch: typeof globalThis.fetch) => {
    const result = await readWebSource(`https://docs.example.com${path}`, {
      domains: ["docs.example.com"],
      userAgent: "learn-rig/test",
      fetch,
    });
    if ("problem" in result) {
      throw new Error(result.problem.message);
    }
    return result.text;
  };
  const before = await read((_url, init) => fetch(`http://127.0.0.1:${port()}${path}`, init));
  const after = await read(
    createPublicFetch({ resolve: async () => [PUBLIC], request: localRequest(port).request }),
  );
  expect(after).toBe(before);
  expect(await hashSourceText(after)).toBe(await hashSourceText(before));
  expect(after).toContain("niño");
});
