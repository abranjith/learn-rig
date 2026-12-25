import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { apiErrorSchema } from "@learn-rig/contract";
import { readConfig } from "@learn-rig/store";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { fixture, headers, token } from "./helpers/fixture.js";

let context: Awaited<ReturnType<typeof fixture>>;
let app: ReturnType<typeof createApp>;
let notes: string;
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
  app = createApp({
    port: 7317,
    token,
    logger,
    services: { db, home, cache, clock, reconcile: async () => ({ imported: 0 }) },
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
  expect((await send({ id: "notes", path: notes })).status).toBe(200);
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
