import { lookup as dnsLookup } from "node:dns/promises";
import type { ClientRequest, IncomingMessage } from "node:http";
import { Agent, request as httpsRequest, type RequestOptions } from "node:https";
import type { LookupFunction } from "node:net";
import { pipeline, Readable, Transform, type TransformCallback } from "node:stream";
import {
  createBrotliDecompress,
  createGunzip,
  createInflate,
  createInflateRaw,
  createZstdDecompress,
  type Inflate,
  type InflateRaw,
  constants as zlib,
} from "node:zlib";
import { addressInHost, isPublicAddress } from "./public-address.js";

/**
 * The runner's address-checked web transport (FEAT-023). Node's `fetch` can't pin the address it
 * connects to, so a name could answer with a public address when it is checked and a private one
 * when it is used. Here a name is looked up once, every address it returns is checked, and the
 * connection goes to exactly those addresses.
 */

export interface ResolvedAddress {
  readonly address: string;
  readonly family: number;
}

export interface PublicFetchOptions {
  /** Looks a name up (tests). Default: every address the operating system returns. */
  readonly resolve?: (hostname: string) => Promise<readonly ResolvedAddress[]>;
  /** Sends the request (tests). Default: `https.request`. */
  readonly request?: (url: URL, options: RequestOptions) => ClientRequest;
}

/** The host was refused, or its name wasn't found. No connection was made. */
export class HostCheckError extends Error {
  override readonly name = "HostCheckError";
  readonly code: "private_address" | "failed";
  constructor(code: "private_address" | "failed", message: string) {
    super(message);
    this.code = code;
  }
}

/** The refusal of a host. The agent can see it, so it never names the address that was found. */
export function notPublicMessage(host: string): string {
  return `${host} isn't on the public web, so learn-rig doesn't open it (a VPN or a DNS filter can also make a public site look private)`;
}

const stopped = (host: string) =>
  new HostCheckError("failed", `stopped before ${host} was contacted`);

/** Settles with `work`, or rejects as soon as the signal aborts: a name lookup can't be stopped. */
async function untilAborted<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
  onAbort: () => Error,
): Promise<T> {
  if (signal === undefined) {
    return work;
  }
  let listener: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    listener = () => reject(onAbort());
    signal.addEventListener("abort", listener, { once: true });
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    if (listener !== undefined) {
      signal.removeEventListener("abort", listener);
    }
  }
}

async function checkedAddresses(
  hostname: string,
  resolve: NonNullable<PublicFetchOptions["resolve"]>,
  signal: AbortSignal | undefined,
): Promise<readonly ResolvedAddress[]> {
  if (signal?.aborted) {
    throw stopped(hostname);
  }
  const literal = addressInHost(hostname);
  if (literal !== undefined) {
    // Node connects to an address without calling `lookup`, so it is checked here.
    if (!isPublicAddress(literal)) {
      throw new HostCheckError("private_address", notPublicMessage(hostname));
    }
    return [{ address: literal, family: literal.includes(":") ? 6 : 4 }];
  }
  let found: readonly ResolvedAddress[];
  try {
    found = await untilAborted(resolve(hostname), signal, () => stopped(hostname));
  } catch (cause) {
    if (cause instanceof HostCheckError) {
      throw cause;
    }
    const code = (cause as NodeJS.ErrnoException).code;
    throw new HostCheckError(
      "failed",
      `the name ${hostname} was not found${code === undefined ? "" : ` (${code})`}`,
    );
  }
  if (found.length === 0) {
    throw new HostCheckError("failed", `the name ${hostname} has no address`);
  }
  // One private answer is enough to refuse: the connection could go to any of them.
  if (!found.every(({ address }) => isPublicAddress(address))) {
    throw new HostCheckError("private_address", notPublicMessage(hostname));
  }
  return found;
}

/** A `lookup` that only ever answers with the addresses that were checked. */
function pinnedLookup(addresses: readonly ResolvedAddress[]): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all === true) {
      callback(
        null,
        addresses.map(({ address, family }) => ({ address, family })),
      );
      return;
    }
    const first = addresses[0] as ResolvedAddress;
    callback(null, first.address, first.family);
  };
}

/** `deflate` means zlib data, but some servers send raw deflate; the first byte tells. */
class DeflateDecoder extends Transform {
  #inflate: Inflate | InflateRaw | undefined;

  override _transform(chunk: Buffer, encoding: BufferEncoding, callback: TransformCallback): void {
    if (this.#inflate === undefined) {
      const first = chunk[0];
      if (first === undefined) {
        callback();
        return;
      }
      const inflate = (first & 0x0f) === 0x08 ? createInflate() : createInflateRaw();
      inflate.on("data", (data: Buffer) => {
        if (!this.push(data)) {
          inflate.pause();
        }
      });
      inflate.on("end", () => this.push(null));
      inflate.on("error", (cause) => this.destroy(cause));
      this.#inflate = inflate;
    }
    this.#inflate.write(chunk, encoding, callback);
  }

  override _read(size: number): void {
    this.#inflate?.resume();
    super._read(size);
  }

  override _final(callback: (error?: Error | null) => void): void {
    if (this.#inflate === undefined) {
      this.push(null);
    } else {
      this.#inflate.end();
    }
    callback();
  }

  override _destroy(cause: Error | null, callback: (error?: Error | null) => void): void {
    this.#inflate?.destroy();
    callback(cause);
  }
}

/** The decoders for a `content-encoding`, last applied first. Lenient on cut-off data, as fetch. */
function decodersFor(header: string | undefined): Transform[] {
  const encodings = (header ?? "")
    .toLowerCase()
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "" && part !== "identity");
  return encodings.reverse().map((encoding) => {
    switch (encoding) {
      case "gzip":
      case "x-gzip":
        return createGunzip({ flush: zlib.Z_SYNC_FLUSH, finishFlush: zlib.Z_SYNC_FLUSH });
      case "deflate":
        return new DeflateDecoder();
      case "br":
        return createBrotliDecompress({
          flush: zlib.BROTLI_OPERATION_FLUSH,
          finishFlush: zlib.BROTLI_OPERATION_FLUSH,
        });
      case "zstd":
        return createZstdDecompress({
          flush: zlib.ZSTD_e_continue,
          finishFlush: zlib.ZSTD_e_end,
        });
      default:
        throw new Error(`the page has an unknown content encoding: ${encoding.slice(0, 40)}`);
    }
  });
}

const NULL_BODY = new Set([204, 205, 304]);
const BODY_BUFFER_BYTES = 64 * 1024;

function toResponse(incoming: IncomingMessage): Response {
  const status = incoming.statusCode ?? 0;
  const headers = new Headers();
  for (let i = 0; i + 1 < incoming.rawHeaders.length; i += 2) {
    headers.append(incoming.rawHeaders[i] as string, incoming.rawHeaders[i + 1] as string);
  }
  if (NULL_BODY.has(status)) {
    incoming.destroy();
    return new Response(null, { status, headers });
  }
  const decoders = decodersFor(headers.get("content-encoding") ?? undefined);
  let body: Readable = incoming;
  if (decoders.length > 0) {
    // `pipeline` passes an error or a cancel on to every stream, so the socket closes too.
    pipeline([incoming, ...decoders], () => {});
    body = decoders.at(-1) as Transform;
  }
  const web = Readable.toWeb(body, {
    strategy: new ByteLengthQueuingStrategy({ highWaterMark: BODY_BUFFER_BYTES }),
  });
  return new Response(web as ReadableStream<Uint8Array<ArrayBuffer>>, { status, headers });
}

const resolveAll = (hostname: string) => dnsLookup(hostname, { all: true });
const sendRequest = (url: URL, options: RequestOptions) => httpsRequest(url, options);

/**
 * A `fetch` for one https GET to a public host. It never follows a redirect: the caller checks
 * each new address first. A refused host or a failed name lookup is a `HostCheckError`.
 */
export function createPublicFetch(options: PublicFetchOptions = {}): typeof fetch {
  const resolve = options.resolve ?? resolveAll;
  const send = options.request ?? sendRequest;
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.protocol !== "https:" || (init?.method ?? "GET").toUpperCase() !== "GET") {
      throw new TypeError("only https GET requests are supported");
    }
    const signal = init?.signal ?? undefined;
    const addresses = await checkedAddresses(url.hostname, resolve, signal);
    const headers = new Headers(init?.headers);
    // What Node's own `fetch` sends over https, so that sites answer the same way.
    headers.set("accept-language", "*");
    headers.set("sec-fetch-mode", "cors");
    headers.set("accept-encoding", "br, gzip, deflate, zstd");

    return new Promise<Response>((fulfil, reject) => {
      // Its own agent: no connection is shared, and no proxy from the environment is used.
      const request = send(url, {
        method: "GET",
        headers: Object.fromEntries(headers),
        // It names its protocol as `fetch` does: some sites answer differently without it.
        agent: new Agent({ keepAlive: false, ALPNProtocols: ["http/1.1"] }),
        lookup: pinnedLookup(addresses),
      });
      let response: IncomingMessage | undefined;
      const onAbort = () => {
        const reason = signal?.reason instanceof Error ? signal.reason : new Error("aborted");
        response?.destroy(reason);
        request.destroy(reason);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      // Stays after the response arrived, so a late socket error is never unhandled.
      request.on("error", reject);
      request.on("close", () => {
        signal?.removeEventListener("abort", onAbort);
        reject(new Error(`${url.hostname} closed the connection without an answer`));
      });
      request.on("response", (incoming) => {
        response = incoming;
        try {
          fulfil(toResponse(incoming));
        } catch (cause) {
          incoming.on("error", () => {});
          incoming.destroy();
          reject(cause);
        }
      });
      request.end();
    });
  };
}
