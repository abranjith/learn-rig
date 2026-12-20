import { timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ApiError } from "./errors.js";

export function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function apiPath(path: string): boolean {
  return path === "/api" || path.startsWith("/api/");
}

/** Static visual-explainer pages the shell frames; they get their own, stricter policy. */
export function visualsPath(path: string): boolean {
  return path.startsWith("/visuals/");
}

/**
 * A visual is a self-contained page with inline script and style and no network access. It may be
 * framed only by the shell, and runs sandboxed even when opened directly (plan §8).
 */
export const VISUALS_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
  "sandbox allow-scripts",
].join("; ");

export type LocalPort = number | (() => number);
export function currentPort(port: LocalPort): number {
  return typeof port === "number" ? port : port();
}

export function localRequest(port: LocalPort): MiddlewareHandler {
  return async (c, next) => {
    const actual = currentPort(port);
    const hosts = [`127.0.0.1:${actual}`, `localhost:${actual}`];
    const host = c.req.header("host");
    if (!host || !hosts.includes(host))
      throw new ApiError(421, "bad_host", "Use the local server URL");
    const origin = c.req.header("origin");
    const upgrade =
      c.req.path === "/ws" ||
      c.req.path.startsWith("/ws/") ||
      c.req.header("upgrade") !== undefined;
    if (
      (origin === undefined && (c.req.method !== "GET" || upgrade)) ||
      (origin !== undefined && !hosts.some((host) => origin === `http://${host}`))
    ) {
      throw new ApiError(403, "bad_origin", "Request origin is not allowed");
    }
    await next();
  };
}

export function authorize(token: string): MiddlewareHandler {
  return async (c, next) => {
    if (apiPath(c.req.path)) {
      const supplied = c.req.header("authorization") ?? "";
      if (!supplied.startsWith("Bearer ") || !safeEqual(token, supplied.slice(7))) {
        throw new ApiError(401, "unauthorized", "Session token is missing or invalid");
      }
    }
    await next();
  };
}

export function limitApiBody(): MiddlewareHandler {
  const sizeLimit = bodyLimit({
    maxSize: 64 * 1024,
    onError: (c) => new ApiError(413, "invalid_request", "Request body exceeds 64 KiB").response(c),
  });
  return (c, next) => {
    if (!apiPath(c.req.path)) return next();
    return sizeLimit(c, async () => {
      if (
        (c.req.method === "POST" || c.req.method === "PATCH") &&
        c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
      ) {
        throw new ApiError(415, "invalid_request", "Expected Content-Type application/json");
      }
      await next();
    });
  };
}

export function responseHeaders(port: LocalPort): MiddlewareHandler {
  return async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    if (apiPath(c.req.path)) c.header("Cache-Control", "no-store");
    if (!c.res.headers.get("content-type")?.startsWith("text/html")) {
      // Not a page: no policy needed.
    } else if (visualsPath(c.req.path)) {
      c.header("Content-Security-Policy", VISUALS_CSP);
    } else {
      const actual = currentPort(port);
      c.header(
        "Content-Security-Policy",
        [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data:",
          "font-src 'self'",
          `connect-src 'self' ws://127.0.0.1:${actual} ws://localhost:${actual}`,
          "object-src 'none'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
          "form-action 'none'",
        ].join("; "),
      );
    }
    for (const header of [...c.res.headers.keys()]) {
      if (header.startsWith("access-control-")) c.header(header, undefined);
    }
  };
}
