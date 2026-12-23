import { hostAllowed } from "@learn-rig/contract";
import { htmlToText, normalizeSourceText } from "./normalize.js";
import { pageDetails } from "./page-details.js";
import { isLocalHost } from "./public-address.js";
import { createPublicFetch, HostCheckError, notPublicMessage } from "./public-fetch.js";
import {
  MAX_SOURCE_BYTES,
  type ReadProblem,
  type ReadProblemCode,
  type ReadResult,
  readProblem,
} from "./types.js";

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

/** Instead of a list of domains: any host on the public web (research, FEAT-023). */
export const ANY_PUBLIC_HOST = "any-public-host";

export interface WebReaderOptions {
  /**
   * The policy's web domains; every hop must be on one (domain or subdomain). With
   * `ANY_PUBLIC_HOST` only this check is skipped: https and the address checks always apply.
   */
  readonly domains: readonly string[] | typeof ANY_PUBLIC_HOST;
  /** Sites that are refused before they are contacted, also after a redirect (with subdomains). */
  readonly blocked?: readonly string[];
  /** `learn-rig/<version>`: nothing personal. */
  readonly userAgent: string;
  /** Tests only. The default checks every address before it connects. */
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly signal?: AbortSignal;
}

/** One address tried while opening a page. */
export interface PageHop {
  readonly host: string;
  /** False when the host was refused or its name wasn't found: no request was sent. */
  readonly contacted: boolean;
}

/** What opening a page gave: its text and where it ended, or why it could not be read. */
export type WebPageRead =
  | {
      readonly text: string;
      /** The address after redirects, without its fragment. */
      readonly finalUrl: string;
      /** Lower case, without parameters. */
      readonly mediaType: string;
      /** The title and the day of publication, when an HTML page's metadata states them. */
      readonly title?: string;
      readonly published?: string;
      readonly hops: readonly PageHop[];
    }
  | { readonly problem: ReadProblem; readonly hops: readonly PageHop[] };

/** Why a url may not be opened, or undefined when it may. */
function urlProblem(
  url: URL,
  { domains, blocked = [] }: Pick<WebReaderOptions, "domains" | "blocked">,
): ReadProblem | undefined {
  const refuse = (code: ReadProblemCode, message: string): ReadProblem => ({ code, message });
  if (url.protocol !== "https:") {
    return refuse("not_allowed", `${url.href} is not https`);
  }
  if (url.username !== "" || url.password !== "") {
    return refuse("not_allowed", "a source url must not carry credentials");
  }
  if (hostAllowed(url.hostname, blocked)) {
    return refuse("avoided_site", `${url.hostname} is a site the learner doesn't want to use`);
  }
  if (domains !== ANY_PUBLIC_HOST && !hostAllowed(url.hostname, domains)) {
    return refuse("not_allowed", `${url.hostname} is not among the policy's web domains`);
  }
  if (isLocalHost(url.hostname)) {
    return refuse("private_address", notPublicMessage(url.hostname));
  }
  return undefined;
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
 * Opens a web page. Redirects are followed by hand, at most five, and each hop must stay https,
 * allowed by `domains` and on the public web. No cookies, no credentials. Only HTML, plain text
 * and Markdown are read; HTML is reduced to its readable text. Never throws: a page that can't
 * be read is a problem, and `hops` lists every host that was tried either way.
 */
export async function openWebPage(url: string, options: WebReaderOptions): Promise<WebPageRead> {
  const doFetch = options.fetch ?? createPublicFetch();
  const maxBytes = options.maxBytes ?? MAX_SOURCE_BYTES;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? WEB_TIMEOUT_MS);
  const signal =
    options.signal === undefined ? timeout : AbortSignal.any([timeout, options.signal]);
  const hops: PageHop[] = [];
  const problem = (code: ReadProblemCode, message: string): WebPageRead => ({
    problem: { code, message },
    hops,
  });
  if (!URL.canParse(url)) {
    return problem("not_allowed", `${url} is not a url`);
  }
  let current = new URL(url);
  try {
    for (let hop = 0; ; hop += 1) {
      const refused = urlProblem(current, options);
      if (current.hostname !== "") {
        hops.push({ host: current.hostname, contacted: refused === undefined });
      }
      if (refused !== undefined) {
        return { problem: refused, hops };
      }
      current.hash = "";
      const response = await doFetch(current.href, {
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
          return problem("redirect", `${current.href} redirected without a location`);
        }
        if (hop >= MAX_REDIRECTS) {
          return problem("redirect", `${url} redirected more than ${MAX_REDIRECTS} times`);
        }
        current = new URL(location, current);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        return problem("http_status", `${current.href} answered ${response.status}`);
      }
      const [type = "", ...params] = (response.headers.get("content-type") ?? "")
        .split(";")
        .map((part) => part.trim());
      const mediaType = type.toLowerCase();
      if (!TEXT_TYPES.has(mediaType)) {
        await response.body?.cancel();
        return problem(
          "not_text",
          `${current.href} is ${mediaType || "of no stated type"}, not text`,
        );
      }
      const length = Number(response.headers.get("content-length") ?? Number.NaN);
      if (Number.isFinite(length) && length > maxBytes) {
        await response.body?.cancel();
        return problem("too_large", `${current.href} is larger than ${maxBytes} bytes`);
      }
      const bytes = await readCapped(response.body, maxBytes);
      if (bytes === undefined) {
        return problem("too_large", `${current.href} is larger than ${maxBytes} bytes`);
      }
      const charset = params
        .find((param) => param.toLowerCase().startsWith("charset="))
        ?.slice("charset=".length)
        .replace(/^"|"$/g, "");
      const decoded = decode(bytes, charset);
      const text = mediaType === "text/html" ? htmlToText(decoded) : decoded;
      const tooLittle = tooLittleText(current.href, text);
      if (tooLittle !== undefined && "problem" in tooLittle) {
        return { problem: tooLittle.problem, hops };
      }
      const details = mediaType === "text/html" ? pageDetails(decoded) : {};
      return { text, finalUrl: current.href, mediaType, ...details, hops };
    }
  } catch (cause) {
    const last = hops.at(-1);
    if (cause instanceof HostCheckError && last !== undefined) {
      hops[hops.length - 1] = { ...last, contacted: false };
    }
    if (timeout.aborted) {
      return problem(
        "timeout",
        `${url} took longer than ${options.timeoutMs ?? WEB_TIMEOUT_MS} ms`,
      );
    }
    if (cause instanceof HostCheckError) {
      return problem(cause.code, cause.message);
    }
    // Node reports several failed addresses as one error without a message, only a code.
    const { message, code } = cause as NodeJS.ErrnoException;
    return problem("failed", `${url} cannot be fetched: ${message || code || "unknown error"}`);
  }
}

/** Reads a web source again (plan §7): `openWebPage`, reduced to the text or the problem. */
export async function readWebSource(url: string, options: WebReaderOptions): Promise<ReadResult> {
  const read = await openWebPage(url, options);
  return "problem" in read ? { problem: read.problem } : { text: read.text };
}
