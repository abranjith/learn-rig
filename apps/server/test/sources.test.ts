import { mkdir, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createAdaptorServer } from "@hono/node-server";
import { apiErrorSchema } from "@learn-rig/contract";
import { readConfig } from "@learn-rig/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { FolderPicker } from "../src/sources/folder-picker.js";
import { fixture, headers, token } from "./helpers/fixture.js";

let context: Awaited<ReturnType<typeof fixture>>;
let app: ReturnType<typeof createApp>;
let notes: string;
let pickFolder: ReturnType<typeof vi.fn<FolderPicker>>;
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
const send = (body: unknown, extra: Record<string, string> = {}) =>
  app.request("/api/sources", {
    method: "POST",
    headers: { ...headers, ...extra },
    body: JSON.stringify(body),
  });
const sources = async () => (await readConfig(context.home.home.path)).sources;

beforeEach(async () => {
  context = await fixture();
  const { home, db, cache, clock } = context;
  pickFolder = vi.fn<FolderPicker>(async () => ({ status: "cancelled" }));
  app = createApp({
    port: 7317,
    token,
    logger,
    services: { db, home, cache, clock, reconcile: async () => ({ imported: 0 }), pickFolder },
  });
  notes = join(context.folder, "zebra-notes");
  await mkdir(notes);
});
afterEach(() => context.close());

it("adds a folder and answers without its path", async () => {
  const response = await send({ id: "notes", path: notes });
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ id: "notes", type: "local" });
  expect(Object.keys(await sources())).toEqual(["notes"]);
  const again = await send({ id: "other-name", path: notes });
  expect([again.status, await again.json()]).toEqual([200, { id: "notes", type: "local" }]);
  expect(JSON.stringify(Object.values(logger).map(({ mock }) => mock.calls))).not.toContain(
    "zebra",
  );
});

it("says which field to change, without the path", async () => {
  await send({ id: "taken", path: notes });
  const other = join(context.folder, "zebra-other");
  await mkdir(other);
  const file = join(context.folder, "zebra.md");
  await writeFile(file, "x");
  for (const [id, path, status, code, field] of [
    ["taken", other, 409, "source_id_taken", "id"],
    ["new", "zebra-notes", 422, "source_folder_incomplete", "path"],
    ["new", join(context.folder, "zebra-gone"), 422, "source_folder_missing", "path"],
    ["new", file, 422, "source_folder_file", "path"],
    ["new", context.home.home.path, 422, "source_folder_too_wide", "path"],
  ] as const) {
    const response = await send({ id, path });
    const text = await response.text();
    const { error } = apiErrorSchema.parse(JSON.parse(text));
    expect([response.status, error.code, error.issues?.[0]?.path]).toEqual([status, code, field]);
    expect(text).not.toContain("zebra");
  }
  expect(Object.keys(await sources())).toEqual(["taken"]);
});

it("takes nothing but a name and a folder, from this app only", async () => {
  for (const body of [
    { id: "Not An Id", path: notes },
    { id: "notes", path: " " },
    { id: "notes", path: notes, type: "mcp" },
    { id: "notes", command: "program" },
  ])
    expect((await send(body)).status).toBe(422);
  expect((await send({ id: "notes", path: notes }, { origin: "http://evil.example" })).status).toBe(
    403,
  );
  expect((await send({ id: "notes", path: notes }, { authorization: "Bearer no" })).status).toBe(
    401,
  );
  expect(await sources()).toEqual({});
});

describe("the folder window", () => {
  const pick = (extra: Record<string, string> = {}) =>
    app.request("/api/folder-picker", { method: "POST", headers: { ...headers, ...extra } });

  it("gives what the learner did, and adds nothing by itself", async () => {
    expect(await (await pick()).json()).toEqual({ status: "cancelled" });
    pickFolder.mockResolvedValue({ status: "picked", path: notes });
    expect(await (await pick()).json()).toEqual({ status: "picked", path: notes });
    expect(await sources()).toEqual({});
    expect(JSON.stringify(Object.values(logger).map(({ mock }) => mock.calls))).not.toContain(
      "zebra",
    );
  });

  it("opens for this app only", async () => {
    expect((await pick({ origin: "http://evil.example" })).status).toBe(403);
    expect((await pick({ authorization: "Bearer no" })).status).toBe(401);
    expect(pickFolder).not.toHaveBeenCalled();
  });

  it("opens once at a time, also after a failure", async () => {
    let fail = (_: Error) => {};
    pickFolder.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    const first = pick();
    await vi.waitFor(() => expect(pickFolder).toHaveBeenCalledOnce());
    const second = await pick();
    expect([second.status, apiErrorSchema.parse(await second.json()).error.code]).toEqual([
      409,
      "folder_window_open",
    ]);
    fail(new Error("broken"));
    expect((await first).status).toBe(500);
    expect((await pick()).status).toBe(200);
  });

  it("closes when the page stops waiting", async () => {
    const aborted = vi.fn();
    pickFolder.mockImplementationOnce(
      (signal) =>
        new Promise((resolve) => {
          signal.addEventListener("abort", () => {
            aborted();
            resolve({ status: "cancelled" });
          });
        }),
    );
    // The port in the address is the one the app expects, not the one it listens on.
    const server = createAdaptorServer({ fetch: app.fetch });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const page = request({
        port,
        host: "127.0.0.1",
        method: "POST",
        path: "/api/folder-picker",
        headers: { ...headers, host: "127.0.0.1:7317" },
      });
      page.on("error", () => {});
      page.end();
      await vi.waitFor(() => expect(pickFolder).toHaveBeenCalledOnce());
      page.destroy();
      await vi.waitFor(() => expect(aborted).toHaveBeenCalledOnce());
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
