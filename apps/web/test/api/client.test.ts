import { rigListSchema } from "@learn-rig/contract";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiFetch, openJobSocket } from "../../src/api/client.js";
import { readSessionToken } from "../../src/api/token.js";

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/#token=fresh-session");
});
afterEach(() => vi.unstubAllGlobals());

it("moves the URL token to sessionStorage and reuses it after reload", () => {
  expect(readSessionToken()).toBe("fresh-session");
  expect(window.location.hash).toBe("");
  expect(readSessionToken()).toBe("fresh-session");
});

it("sends a bearer token only to the same local API and parses the response", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ rigs: [], unreadable: [] }));
  vi.stubGlobal("fetch", fetch);
  expect(await apiFetch("/api/rigs", rigListSchema)).toEqual({ rigs: [], unreadable: [] });
  expect(fetch.mock.calls[0]?.[1]?.headers).toBeInstanceOf(Headers);
  const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers);
  expect(headers.get("authorization")).toBe("Bearer fresh-session");
  await expect(apiFetch("https://example.invalid/api/rigs", rigListSchema)).rejects.toThrow(
    "same-origin",
  );
  expect(fetch).toHaveBeenCalledOnce();
});

it("reports an expired session on 401", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
  await expect(apiFetch("/api/rigs", rigListSchema)).rejects.toMatchObject({
    status: 401,
    code: "unauthorized",
    message: expect.stringContaining("Session expired"),
  });
});

it("sends auth as the first socket message", () => {
  class Socket extends EventTarget {
    readonly send = vi.fn();
  }
  vi.stubGlobal("WebSocket", Socket);
  const socket = openJobSocket("01ARZ3NDEKTSV4RRFFQ69G5FAV");
  socket.dispatchEvent(new Event("open"));
  expect(socket.send).toHaveBeenCalledExactlyOnceWith('{"type":"auth","token":"fresh-session"}');
});
