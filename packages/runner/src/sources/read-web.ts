import { hostAllowed } from "@learn-rig/contract";
import { htmlToText, normalizeSourceText } from "./normalize.js";
import { MAX_SOURCE_BYTES, type ReadResult, readProblem } from "./types.js";

/** How many redirects the runner follows for one source. */
export const MAX_REDIRECTS = 5;
/** How long one web source may take, in milliseconds. */
export const WEB_TIMEOUT_MS = 30_000;

/**
 * Fewest characters of normalized text a web source must have (FEAT-005 TASK-009). A page built
 * by JavaScript has almost none without running it, and its fingerprint would cover nothing.
 */
export const MIN_WEB_TEXT_CHARS = 200;

/** The refusal of a page with too little readable text, or undefined when it has enough. */
export function tooLittleText(url: string, text: string): ReadResult | undefined {
  const length = normalizeSourceText(text).trim().length;
  if (length >= MIN_WEB_TEXT_CHARS) {
    return undefined;
  }
  return readProblem(
    "too_little_text",
    `${url} has almost no readable text without running JavaScript (${length} characters), so it can't be cited; cite another page, or add an MCP source that returns this site's documentation as text (\`rig sources add … --mcp-command …\`)`,
  );
}

const TEXT_TYPES = new Set(["text/html", "text/plain", "text/markdown"]);

export interface WebReaderOptions {
  /** The policy's web domains; every hop must be on one (domain or subdomain). */
  readonly domains: readonly string[];
  /** `learn-rig/<version>`: nothing personal. */
  readonly userAgent: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly signal?: AbortSignal;
}

function checkUrl(value: string, domains: readonly string[]): URL | ReadResult {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return readProblem("not_allowed", `${value} is not a url`);
  }
  if (url.protocol !== "https:") {
    return readProblem("not_allowed", `${url.href} is not https`);
  }
  if (url.username !== "" || url.password !== "") {
    return readProblem("not_allowed", "a source url must not carry credentials");
  }
  if (!hostAllowed(url.hostname, domains)) {
    return readProblem("not_allowed", `${url.hostname} is not among the policy's web domains`);
  }
  url.hash = "";
  return url;
}

async function readCapped(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array | undefined> {
  if (body === null) {
    return new Uint8Array();
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function decode(bytes: Uint8Array, charset: string | undefined): string {
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/**
 * Fetches a web source again (plan §7). Redirects are followed by hand, at most five, and each
 * must stay https and on an allowed domain. No cookies, no credentials. Only HTML, plain text
 * and Markdown are read; HTML is reduced to its readable text.
 */
export async function readWebSource(url: string, options: WebReaderOptions): Promise<ReadResult> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const maxBytes = options.maxBytes ?? MAX_SOURCE_BYTES;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? WEB_TIMEOUT_MS);
  const signal =
    options.signal === undefined ? timeout : AbortSignal.any([timeout, options.signal]);
  let current = url;
  try {
    for (let hop = 0; ; hop += 1) {
      const checked = checkUrl(current, options.domains);
      if (!(checked instanceof URL)) {
        return checked;
      }
      const response = await doFetch(checked.href, {
        redirect: "manual",
        credentials: "omit",
        headers: {
          "user-agent": options.userAgent,
          accept: "text/html, text/plain, text/markdown;q=0.9",
        },
        signal,
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const location = response.headers.get("location");
        if (location === null) {
          return readProblem("redirect", `${checked.href} redirected without a location`);
        }
        if (hop >= MAX_REDIRECTS) {
          return readProblem("redirect", `${url} redirected more than ${MAX_REDIRECTS} times`);
        }
        current = new URL(location, checked).href;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        return readProblem("http_status", `${checked.href} answered ${response.status}`);
      }
      const [type = "", ...params] = (response.headers.get("content-type") ?? "")
        .split(";")
        .map((part) => part.trim());
      const mediaType = type.toLowerCase();
      if (!TEXT_TYPES.has(mediaType)) {
        await response.body?.cancel();
        return readProblem(
          "not_text",
          `${checked.href} is ${mediaType || "of no stated type"}, not text`,
        );
      }
      const length = Number(response.headers.get("content-length") ?? Number.NaN);
      if (Number.isFinite(length) && length > maxBytes) {
        await response.body?.cancel();
        return readProblem("too_large", `${checked.href} is larger than ${maxBytes} bytes`);
      }
      const bytes = await readCapped(response.body, maxBytes);
      if (bytes === undefined) {
        return readProblem("too_large", `${checked.href} is larger than ${maxBytes} bytes`);
      }
      const charset = params
        .find((param) => param.toLowerCase().startsWith("charset="))
        ?.slice("charset=".length)
        .replace(/^"|"$/g, "");
      const text = decode(bytes, charset);
      const extracted = mediaType === "text/html" ? htmlToText(text) : text;
      return tooLittleText(checked.href, extracted) ?? { text: extracted };
    }
  } catch (cause) {
    if (timeout.aborted) {
      return readProblem(
        "timeout",
        `${url} took longer than ${options.timeoutMs ?? WEB_TIMEOUT_MS} ms`,
      );
    }
    return readProblem("failed", `${url} cannot be fetched: ${(cause as Error).message}`);
  }
}
