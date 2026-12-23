import { type ClientRequest, request as httpRequest } from "node:http";
import type { RequestOptions } from "node:https";
import type { PublicFetchOptions, ResolvedAddress } from "../../src/sources/public-fetch.js";

/** An address that passes the check; no test ever connects to it. */
export const PUBLIC: ResolvedAddress = { address: "93.184.216.34", family: 4 };
export const PUBLIC_V6: ResolvedAddress = { address: "2606:4700:4700::1111", family: 6 };
export const PRIVATE: ResolvedAddress = { address: "192.168.0.1", family: 4 };

export interface SentRequest {
  readonly url: string;
  readonly options: RequestOptions;
  /** What the pinned lookup answers in each callback form. */
  readonly all: unknown;
  readonly single: unknown;
}

/**
 * Stands in for `https.request`: records the request, asks its `lookup` as Node would, and sends
 * it to a local http server instead.
 */
export function localRequest(port: () => number): {
  readonly sent: SentRequest[];
  readonly request: NonNullable<PublicFetchOptions["request"]>;
} {
  const sent: SentRequest[] = [];
  return {
    sent,
    request(url, options): ClientRequest {
      let all: unknown;
      let single: unknown;
      options.lookup?.(url.hostname, { all: true }, (error, addresses) => {
        all = error ?? addresses;
      });
      options.lookup?.(url.hostname, {}, (error, address, family) => {
        single = error ?? { address, family };
      });
      sent.push({ url: url.href, options, all, single });
      return httpRequest(`http://127.0.0.1:${port()}${url.pathname}${url.search}`, {
        method: options.method,
        headers: { ...(options.headers as Record<string, string>), "x-test-host": url.hostname },
      });
    },
  };
}
