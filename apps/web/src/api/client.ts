import { apiErrorSchema, ulidSchema } from "@learn-rig/contract";
import { readSessionToken, SESSION_EXPIRED } from "./token.js";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly issues: ReadonlyArray<{
    path: string;
    message: string;
    code?: string | undefined;
  }>;
  constructor(status: number, code: string, message: string, issues: ApiError["issues"] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

export async function apiFetch<T>(
  path: string,
  schema: { parse(value: unknown): T },
  init?: RequestInit,
): Promise<T> {
  const target = new URL(path, window.location.origin);
  if (target.origin !== window.location.origin || !target.pathname.startsWith("/api/")) {
    throw new TypeError("API requests must use a same-origin /api/ path");
  }
  const token = readSessionToken();
  if (!token) throw new ApiError(401, "unauthorized", SESSION_EXPIRED);
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(target, { ...init, headers, redirect: "error" });
  if (response.status === 401) throw new ApiError(401, "unauthorized", SESSION_EXPIRED);
  if (!response.ok) {
    const body = apiErrorSchema.safeParse(await response.json().catch(() => undefined));
    const error = body.data?.error;
    throw new ApiError(
      response.status,
      error?.code ?? "internal",
      error?.message ?? "The request failed",
      error?.issues,
    );
  }
  return schema.parse(await response.json());
}

export function openJobSocket(id: string): WebSocket {
  const token = readSessionToken();
  if (!token) throw new ApiError(401, "unauthorized", SESSION_EXPIRED);
  const url = new URL(`/ws/jobs/${ulidSchema.parse(id)}`, window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url);
  socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "auth", token })), {
    once: true,
  });
  return socket;
}
