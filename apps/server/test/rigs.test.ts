import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  apiErrorSchema,
  rigDetailSchema,
  rigListSchema,
  rigRegistrationSchema,
  settingsSchema,
} from "@learn-rig/contract";
import { afterEach, beforeEach, expect, it } from "vitest";
import { copyRig, fixture, headers, host, origin } from "./helpers/fixture.js";

let context: Awaited<ReturnType<typeof fixture>>;
beforeEach(async () => {
  context = await fixture();
});
afterEach(async () => {
  await context.close();
});

it("lists valid and invalid catalog rows separately from unreadable manifests", async () => {
  const broken = join(context.home.library.path, "broken");
  await copyRig("spanish-mini", broken);
  await writeFile(join(broken, "curriculum.yaml"), "broken: [");
  const unreadable = join(context.home.library.path, "unreadable");
  await mkdir(unreadable);
  await writeFile(join(unreadable, "rig.yaml"), "broken: [");
  await context.cache.refresh();
  const reply = await context.app.request("/api/rigs", { headers });
  expect(reply.status).toBe(200);
  const list = rigListSchema.parse(await reply.json());
  expect(list.rigs).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: "aws-mini",
        availability: "available",
        counts: expect.any(Object),
      }),
      expect.objectContaining({ id: "spanish-mini", availability: "invalid" }),
    ]),
  );
  expect(list.unreadable).toEqual([expect.objectContaining({ path: unreadable })]);
  const unavailable = list.rigs.find(({ availability }) => availability === "invalid");
  const response = await context.app.request(`/api/rigs/${unavailable?.uuid}`, { headers });
  expect(rigDetailSchema.parse(await response.json())).toMatchObject({
    availability: "invalid",
    problems: { errors: expect.any(Number) },
  });
});

it("returns manifest, coverage and phases and detects human-id ambiguity", async () => {
  const response = await context.app.request("/api/rigs/aws-mini", { headers });
  expect(response.status).toBe(200);
  const detail = rigDetailSchema.parse(await response.json());
  expect(detail).toMatchObject({
    availability: "available",
    manifest: {
      goal: "Design sound AWS architectures for production workloads.",
      bridges: [expect.objectContaining({ id: "azure" })],
    },
    coverage: expect.any(Object),
    phases: expect.any(Array),
  });
  const other = join(context.home.library.path, "another");
  await copyRig("aws-mini", other);
  const manifest = join(other, "rig.yaml");
  await writeFile(
    manifest,
    (await readFile(manifest, "utf8"))
      .replace(/^ {2}goal:.*$/m, "")
      .replace(detail.uuid, "650f350f-0986-4666-a9ed-1adcba192316"),
  );
  await context.cache.refresh();
  const otherDetail = await context.app.request("/api/rigs/650f350f-0986-4666-a9ed-1adcba192316", {
    headers,
  });
  expect(otherDetail.status).toBe(200);
  expect(await otherDetail.json()).not.toHaveProperty("manifest.goal");
  expect((await context.app.request("/api/rigs/aws-mini", { headers })).status).toBe(409);
  expect((await context.app.request(`/api/rigs/${detail.uuid}`, { headers })).status).toBe(200);
});

it("registers and unregisters external rigs without removing files", async () => {
  const external = join(context.folder, "external");
  const duplicate = join(context.folder, "duplicate");
  await copyRig("spanish-mini", external);
  await copyRig("aws-mini", duplicate);
  const register = (path: string) =>
    context.app.request("/api/rigs", { method: "POST", headers, body: JSON.stringify({ path }) });
  const added = await register(external);
  expect(added.status).toBe(201);
  const { uuid } = rigRegistrationSchema.parse(await added.json());
  expect((await register(external)).status).toBe(200);
  expect((await register(duplicate)).status).toBe(409);
  expect((await register("relative")).status).toBe(422);
  const absent = await register(join(context.folder, "absent"));
  expect([absent.status, apiErrorSchema.parse(await absent.json()).error.code]).toEqual([
    422,
    "not_a_course",
  ]);
  const remove = (id: string) =>
    context.app.request(`/api/rigs/${id}`, { method: "DELETE", headers });
  expect((await remove("aws-mini")).status).toBe(409);
  const removed = await remove(uuid);
  expect(removed.status).toBe(200);
  expect(await removed.json()).toMatchObject({ availability: "unregistered", path: null });
  expect(await readFile(join(external, "rig.yaml"), "utf8")).toContain("spanish-mini");
});

it("patches settings transactionally and permits one rebuild at a time", async () => {
  const uuid = context.cache.resolve("aws-mini").uuid;
  const patch = (body: object) =>
    context.app.request("/api/settings", { method: "PATCH", headers, body: JSON.stringify(body) });
  const result = await patch({
    theme: "new-theme",
    calmMode: true,
    rigs: { [uuid]: { activeBridge: "azure" } },
  });
  expect(settingsSchema.parse(await result.json())).toMatchObject({
    theme: "new-theme",
    calmMode: true,
    rigs: { [uuid]: { activeBridge: "azure" } },
  });
  expect(
    (await patch({ theme: "dark", rigs: { [uuid]: { activeBridge: "invalid" } } })).status,
  ).toBe(422);
  expect(await (await context.app.request("/api/settings", { headers })).json()).toMatchObject({
    theme: "new-theme",
  });
  const rebuild = () =>
    context.app.request("/api/index/rebuild", {
      method: "POST",
      headers,
      body: JSON.stringify({ rig: uuid }),
    });
  const before = context.cache.resolve(uuid).indexedAt;
  const outcomes = await Promise.all([rebuild(), rebuild()]);
  expect(outcomes.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(context.cache.resolve(uuid).indexedAt).not.toEqual(before);
});

it.each([
  ["GET", "/api/rigs"],
  ["POST", "/api/rigs"],
  ["GET", "/api/rigs/aws-mini"],
  ["DELETE", "/api/rigs/aws-mini"],
  ["GET", "/api/settings"],
  ["PATCH", "/api/settings"],
  ["POST", "/api/index/rebuild"],
])("requires auth on %s %s", async (method, path) => {
  const response = await context.app.request(path, { method, headers: { host, origin } });
  expect(response.status).toBe(401);
});
