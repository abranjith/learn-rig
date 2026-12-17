import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { flagListSchema, flagSchema, layerResponseSchema } from "@learn-rig/contract";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { subjectOf } from "../src/routes/flags.js";
import { fixture, headers } from "./helpers/fixture.js";

let context: Awaited<ReturnType<typeof fixture>>;
const base = "/api/rigs/aws-mini";
const flags = `${base}/flags`;
const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
beforeEach(async () => {
  vi.clearAllMocks();
  context = await fixture(logger);
});
afterEach(async () => {
  await context.close();
});

async function loadLayer() {
  const response = await context.app.request(`${base}/nodes/vpc-basics/layers/L0`, { headers });
  return layerResponseSchema.parse(await response.json());
}
function post(input: unknown, authorized = true) {
  const auth = authorized ? headers : { ...headers, authorization: "" };
  return context.app.request(flags, { headers: auth, method: "POST", body: JSON.stringify(input) });
}
async function beatReport() {
  const layer = await loadLayer();
  return {
    nodeId: "vpc-intro",
    reason: "unclear",
    target: { type: "beat", level: 0, blockId: layer.body.beats[0]?.id },
    contentHash: layer.contentHash,
  };
}

it("records a beat using its canonical node, deduplicates and keeps the original note", async () => {
  const request = await beatReport();
  const first = await post({ ...request, note: "  Needs context " });
  expect(first.status).toBe(201);
  const flag = flagSchema.parse(await first.json());
  expect(JSON.stringify(logger.debug.mock.calls)).not.toContain("Needs context");
  expect(flag).toMatchObject({
    nodeId: "vpc-basics",
    note: "Needs context",
    target: request.target,
  });
  const repeated = await post({ ...request, note: "Second note" });
  expect(repeated.status).toBe(200);
  expect(await repeated.json()).toEqual(flag);
  const different = await post({ ...request, reason: "incorrect" });
  expect(different.status).toBe(201);
});

it("validates versions, targets, notes and authorization", async () => {
  const request = await beatReport();
  expect((await post(request, false)).status).toBe(401);
  expect((await post({ ...request, contentHash: `sha256:${"f".repeat(64)}` })).status).toBe(409);
  expect(
    (await post({ ...request, target: { ...request.target, blockId: "absent" } })).status,
  ).toBe(422);
  expect((await post({ ...request, reason: "other", note: " " })).status).toBe(422);
  expect((await post({ ...request, note: "a".repeat(2001) })).status).toBe(422);
  expect(
    (await post({ ...request, target: { type: "question", level: 0, itemId: "absent" } })).status,
  ).toBe(422);
  expect(
    (
      await post({
        ...request,
        target: { type: "bridge_row", bridgeId: "absent", blockId: "absent" },
      })
    ).status,
  ).toBe(422);
});

it("records the overlay version for an existing bridge row", async () => {
  const uuid = context.cache.resolve("aws-mini").uuid;
  await context.app.request("/api/settings", {
    headers,
    method: "PATCH",
    body: JSON.stringify({ rigs: { [uuid]: { activeBridge: "azure" } } }),
  });
  const { bridge } = await loadLayer();
  const row = bridge?.mappings.flatMap(({ rows }) => rows).find(({ id }) => id);
  expect(row).toBeDefined();
  const response = await post({
    nodeId: "vpc-basics",
    reason: "outdated",
    contentHash: bridge?.contentHash,
    target: { type: "bridge_row", bridgeId: bridge?.id, blockId: row?.id },
  });
  expect(response.status).toBe(201);
  expect(flagSchema.parse(await response.json()).target).toMatchObject({
    bridgeId: "azure",
    blockId: row?.id,
  });
  const groups = flagListSchema.parse(await (await context.app.request(flags, { headers })).json());
  expect(groups).toMatchObject([
    { level: null, bridgeId: "azure", contentHash: bridge?.contentHash },
  ]);
});

it("lists only the current version and scopes dismissals to this rig", async () => {
  const request = await beatReport();
  const reported = flagSchema.parse(await (await post(request)).json());
  const list = async () =>
    flagListSchema.parse(await (await context.app.request(flags, { headers })).json());
  expect(await list()).toMatchObject([
    { nodeId: "vpc-basics", flags: [{ ...reported, position: 1 }] },
  ]);

  const dismiss = (id: number) =>
    context.app.request(`${flags}/${id}`, { headers, method: "DELETE" });
  expect((await dismiss(reported.id + 500)).status).toBe(404);
  const response = await dismiss(reported.id);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id: reported.id, dismissed: true });
  expect(await list()).toEqual([]);
  expect((await dismiss(reported.id)).status).toBe(409);
  expect((await post(request)).status).toBe(201);

  const dir = context.cache.resolve("aws-mini").path;
  if (!dir) throw new Error("Fixture rig has no directory");
  const file = join(dir, "nodes", "vpc-basics", "L0.md");
  const markdown = await readFile(file, "utf8");
  await writeFile(
    file,
    markdown.replace("logically isolated network", "separately managed network"),
  );
  await context.cache.refresh();
  expect(await list()).toEqual([]);
});

it("gives question flags the prompt as subject and beat flags none", async () => {
  const layer = await loadLayer();
  await post(await beatReport());
  const response = await post({
    nodeId: "vpc-basics",
    reason: "unclear",
    target: { type: "question", level: 0, itemId: "q-vpc-range" },
    contentHash: layer.contentHash,
  });
  expect(response.status).toBe(201);
  const groups = flagListSchema.parse(await (await context.app.request(flags, { headers })).json());
  const subjects = groups[0]?.flags.map(({ target, subject }) => [target.type, subject]);
  expect(subjects).toEqual(
    expect.arrayContaining([
      ["question", "What do you choose when you create a VPC?"],
      ["beat", undefined],
    ]),
  );
});

it("cuts a long subject to 200 characters", () => {
  expect(subjectOf("  a\n  b ")).toBe("a b");
  const long = subjectOf("word ".repeat(80));
  expect(long).toHaveLength(200);
  expect(long.endsWith("…")).toBe(true);
  expect(subjectOf("x".repeat(200))).toBe("x".repeat(200));
});
